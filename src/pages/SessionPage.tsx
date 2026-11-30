import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import Dexie from 'dexie'
import {
  db,
  DEFAULT_CARDIO_FIELDS,
  DEFAULT_WEIGHT_STEP,
  nextLoadOf,
  type CardioField,
  type Exercise,
  type NextLoad,
  type SessionSwap,
  type SetBlock,
  type SetLog,
  type WorkoutItem,
} from '../db/db'
import {
  deleteSetLog,
  discardSession,
  finishSession,
  saveSetLog,
  setItemSkipped,
  setItemSwap,
  updateSetBlock,
} from '../db/actions'
import {
  getHistoryForBlocks,
  getLadderRatios,
  getLastSetsFor,
  getPreviousExecutionsFor,
  getProgressionSettings,
  getProgressionSuggestion,
  type ProgressionSuggestion,
} from '../db/queries'
import {
  canSwap,
  defaultVariantId,
  exerciseLabel,
  historyFilter,
  historyKey,
  resolveVariantId,
} from '../lib/variants'
import {
  autoDecreaseFloor,
  blockRole,
  buildLadder,
  repsAfterIncrease,
  type LadderEntry,
} from '../lib/ladder'
import { effectiveStart, logBounds } from '../lib/session'
import { useElapsed } from '../hooks/useElapsed'
import { PageHeader } from '../components/PageHeader'
import { EmptyState } from '../components/EmptyState'
import { ConfirmDialog } from '../components/Modal'
import { TimerCell } from '../components/TimerCell'
import { CardioSetRow, type CardioDraft } from '../components/CardioSetRow'
import { HiitRunner, type HiitRun } from '../components/HiitRunner'
import { isHiitBlock } from '../lib/hiit'
import { ExercisePhoto } from '../components/ExercisePhoto'
import { SetBlockModal } from '../components/SetBlockModal'
import { SuggestionBanner } from '../components/SuggestionBanner'
import { RivalLine } from '../components/RivalLine'
import { SwapModal } from '../components/SwapModal'
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChartIcon,
  CheckIcon,
  NoteIcon,
  PlusIcon,
  SkipIcon,
  SwapIcon,
  TrashIcon,
  VideoIcon,
} from '../components/icons'
import { openExternal } from '../lib/image'
import {
  blockPlanParts,
  formatBlockLabel,
  formatBlockPlan,
  formatCardioLog,
  formatDuration,
  formatRelativeDay,
  formatRest,
  formatSeconds,
  formatWeight,
  parseNumber,
  targetReps,
  targetSeconds,
} from '../lib/format'

type Draft = Partial<Record<CardioField | 'weight' | 'reps' | 'note', string>>
type Drafts = Record<string, Draft>

interface Row {
  item: WorkoutItem
  /** O exercício do treino, e a forma com que o treino o faz. */
  planned: Exercise
  plannedVariantId?: string
  /**
   * O que se faz hoje: o planejado, ou o que entrou numa troca temporária. É
   * dele o nome, a foto, o vídeo e o histórico que pré-preenche a tela.
   */
  exercise: Exercise
  variantId?: string
  /** Trocado só nesta sessão: sem sugestão de carga nem marcas ↑↓. */
  swapped: boolean
  /** Exercício + forma de hoje; chave dos mapas de histórico. */
  key: string
  blocks: SetBlock[]
}

const rowKey = (blockId: string, setIndex: number) => `${blockId}#${setIndex}`

/** Mostra número com vírgula, do jeito que se digita no teclado brasileiro. */
function toInput(value: number | undefined): string {
  if (value === undefined) return ''
  return String(value).replace('.', ',')
}

/** O que a sugestão automática virou nesta sessão; ausente enquanto está na tela. */
type SuggestionOutcome = 'aplicada' | 'dispensada'

interface CurrentTarget {
  blockId: string
  itemId: string
}

/**
 * Leva a tela até o que precisa ser feito agora. Sem isso, o bloco concluído
 * encolhe, o conteúdo salta para cima e o próximo fica fora da vista.
 */
/** Altura do cabeçalho fixo; abaixo dela começa a área realmente visível. */
const HEADER_OFFSET = 76

/** Já está à vista por inteiro na área útil? Então não há o que rolar. */
function isComfortablyVisible(element: Element): boolean {
  const box = element.getBoundingClientRect()
  const top = HEADER_OFFSET
  const bottom = window.innerHeight

  // Alvo mais alto que a tela: basta o topo estar na área útil.
  if (box.height > bottom - top) return box.top >= top && box.top < bottom - 80
  return box.top >= top && box.bottom <= bottom
}

function useScrollToCurrent(
  current: CurrentTarget | undefined,
  footerRef: RefObject<HTMLDivElement | null>,
  blockRefs: RefObject<Record<string, HTMLDivElement | null>>,
) {
  const previous = useRef<CurrentTarget | null | undefined>(undefined)

  useEffect(() => {
    const before = previous.current
    // `undefined` é o estado antes da sessão carregar; ainda não há o que rolar.
    if (before === undefined && current === undefined) return
    if (before?.blockId === current?.blockId) return

    const first = before === undefined
    previous.current = current ?? null

    // Sempre o bloco, nunca o cartão do exercício: mirar o cartão põe o título
    // no topo e empurra os sets — o trabalho de verdade — para fora da tela.
    const target = current ? blockRefs.current?.[current.blockId] : footerRef.current
    if (!target) return

    // Rolar um alvo que já está à vista só embaralha a leitura.
    if (isComfortablyVisible(target)) return

    target.scrollIntoView({
      behavior: first ? 'auto' : 'smooth',
      block: current ? 'start' : 'end',
    })
  }, [current, footerRef, blockRefs])
}

export function SessionPage() {
  const { sessionId } = useParams<{ sessionId: string }>()
  const navigate = useNavigate()

  const [drafts, setDrafts] = useState<Drafts>({})
  const [extraSets, setExtraSets] = useState<Record<string, number>>({})
  const [openNotes, setOpenNotes] = useState<Record<string, boolean>>({})
  /**
   * Marcas de subir ou diminuir na próxima vez, tocadas nesta tela. `null` é a
   * marca tirada — diferente de ausente, que cai no que está gravado na série.
   */
  const [marks, setMarks] = useState<Record<string, NextLoad | null>>({})
  /**
   * Por exercício. Distinguir aplicada de dispensada importa para as marcas
   * manuais: aplicada, valem as cargas da sugestão; dispensada, as marcas voltam.
   */
  const [outcomes, setOutcomes] = useState<Record<string, SuggestionOutcome>>({})
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [confirmFinish, setConfirmFinish] = useState(false)
  // Só guardam o que o usuário abriu/fechou na mão; o resto é derivado do
  // progresso, o que faz o bloco concluído fechar e o próximo abrir sozinho.
  const [openBlocks, setOpenBlocks] = useState<Record<string, boolean>>({})
  const [openExercises, setOpenExercises] = useState<Record<string, boolean>>({})
  /** Cronômetro de tiros em andamento, por bloco. */
  const [hiitRuns, setHiitRuns] = useState<Record<string, HiitRun>>({})
  /** Blocos de tiros com a lista de séries aberta; fechada, sobra o cronômetro. */
  const [openHiitRows, setOpenHiitRows] = useState<Record<string, boolean>>({})
  /** Bloco cuja prescrição está sendo ajustada sem sair do treino. */
  const [editingBlock, setEditingBlock] = useState<{
    block: SetBlock
    exercise: Exercise
  } | null>(null)
  /** Exercício cuja troca temporária está aberta, pelo `workoutItemId`. */
  const [swappingItemId, setSwappingItemId] = useState<string | null>(null)

  // Alvos da rolagem automática.
  const blockRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const footerRef = useRef<HTMLDivElement>(null)

  const data = useLiveQuery(async () => {
    if (!sessionId) return null
    const session = await db.sessions.get(sessionId)
    if (!session) return null

    const items = await db.workoutItems
      .where('[workoutId+order]')
      .between([session.workoutId, Dexie.minKey], [session.workoutId, Dexie.maxKey])
      .toArray()

    // O catálogo inteiro, e não só os do treino: a troca temporária precisa
    // dos equivalentes, que podem não estar em treino nenhum.
    const exercises = await db.exercises.toArray()
    const exerciseById = new Map(exercises.map((exercise) => [exercise.id, exercise]))

    const rows: Row[] = []
    for (const item of items) {
      const planned = exerciseById.get(item.exerciseId)
      if (!planned) continue
      const plannedVariantId = resolveVariantId(planned, item.variantId)

      // Troca para um exercício que sumiu do catálogo não tem o que mostrar: a
      // linha volta ao planejado em vez de desaparecer.
      const swap = session.swaps?.[item.id]
      const swapExercise = swap ? exerciseById.get(swap.exerciseId) : undefined
      const exercise = swapExercise ?? planned
      const variantId = swapExercise
        ? resolveVariantId(swapExercise, swap?.variantId)
        : plannedVariantId

      rows.push({
        item,
        planned,
        plannedVariantId,
        exercise,
        variantId,
        swapped: exercise.id !== planned.id || variantId !== plannedVariantId,
        key: historyKey(exercise.id, variantId),
        blocks: await db.setBlocks
          .where('[workoutItemId+order]')
          .between([item.id, Dexie.minKey], [item.id, Dexie.maxKey])
          .toArray(),
      })
    }

    const logs = await db.setLogs.where('sessionId').equals(sessionId).toArray()

    // O histórico é de exercício + forma: o supino na barra não pré-preenche o
    // supino nos halteres. Numa troca, vale o histórico de quem entrou.
    const targets = rows.map((row) => ({
      key: row.key,
      exerciseId: row.exercise.id,
      filter: historyFilter(row.exercise, row.variantId),
    }))

    // A execução mais recente do exercício em qualquer treino é quem manda no
    // preenchimento; as duas consultas abaixo cobrem o que ela não alcança —
    // um bloco que só existe neste treino, um exercício estreando aqui.
    const previousByKey = await getPreviousExecutionsFor(targets, session.workoutId, sessionId)
    const lastByBlock = await getHistoryForBlocks(
      rows.flatMap((row) =>
        row.blocks.map((block) => ({
          key: `${block.id}|${row.key}`,
          blockId: block.id,
          filter: historyFilter(row.exercise, row.variantId),
        })),
      ),
      sessionId,
    )
    const lastByKey = await getLastSetsFor(targets, sessionId)

    // A regra de progressão é a mesma para todos os exercícios: lida uma vez só,
    // fora do laço.
    const progression = await getProgressionSettings()

    // Por linha, e não por exercício: o mesmo supino pode estar no treino com
    // barra e com halteres, cada um com a sua carga. Troca temporária não ganha
    // sugestão — é para não ficar sem treinar, não para medir evolução.
    const suggestions = new Map<string, ProgressionSuggestion>()
    for (const row of rows) {
      if (row.swapped) continue
      const suggestion = await getProgressionSuggestion(
        row.exercise.id,
        row.blocks,
        session.workoutId,
        sessionId,
        progression,
        historyFilter(row.exercise, row.variantId),
      )
      if (suggestion) suggestions.set(row.item.id, suggestion)
    }

    return {
      session,
      rows,
      logs,
      exercises,
      previousByKey,
      lastByBlock,
      lastByKey,
      suggestions,
      ratios: await getLadderRatios(),
    }
  }, [sessionId])

  function patchDraft(key: string, patch: Draft) {
    setDrafts((current) => ({ ...current, [key]: { ...current[key], ...patch } }))
  }

  /**
   * Exercícios pulados nesta sessão. Vem do banco, e não de um estado local,
   * porque um treino atravessa recarregamentos de página — no celular a aba é
   * descartada em segundo plano — e voltar com o exercício desmarcado no meio
   * da série seguinte seria pior que não ter o botão.
   */
  const skipped = useMemo(
    () => new Set(data?.session.skipped ?? []),
    [data],
  )

  /**
   * Quantas séries o bloco mostra: o planejado mais as extras pedidas na mão,
   * ou até a última série registrada, o que for maior. É o maior dos dois, e
   * não a soma: somados, concluir a série extra abria mais uma linha vazia.
   */
  const setCountOf = useCallback(
    (block: SetBlock) => {
      const blockLogs = (data?.logs ?? []).filter((log) => log.blockId === block.id)
      const maxIndex = blockLogs.reduce((max, log) => Math.max(max, log.setIndex), -1)
      return Math.max(block.sets + (extraSets[block.id] ?? 0), maxIndex + 1)
    },
    [data, extraSets],
  )

  const isBlockDone = useCallback(
    (block: SetBlock) =>
      (data?.logs ?? []).filter((log) => log.blockId === block.id).length >=
      setCountOf(block),
    [data, setCountOf],
  )

  /**
   * O primeiro bloco ainda incompleto do treino — é o que fica aberto e o que a
   * tela persegue. Precisa ser memoizado aqui em cima porque o efeito de
   * rolagem é um hook, e hooks não podem vir depois dos returns de carregamento.
   */
  const current = useMemo(() => {
    for (const row of data?.rows ?? []) {
      if (skipped.has(row.item.id)) continue
      for (const block of row.blocks) {
        if (!isBlockDone(block)) return { blockId: block.id, itemId: row.item.id }
      }
    }
    return undefined
  }, [data, isBlockDone, skipped])

  useScrollToCurrent(current, footerRef, blockRefs)

  /**
   * Início efetivo do treino — como os demais hooks, precisa vir antes dos
   * returns de carregamento. Fica `undefined` enquanto nada foi registrado, de
   * propósito: o relógio só começa quando o treino começa. Contá-lo desde o
   * check-in faria o número subir na sala de espera e depois *cair* assim que a
   * primeira série reancorasse a contagem.
   */
  const startedAt = useMemo(() => {
    if (!data || data.logs.length === 0) return undefined
    return effectiveStart(data.session, logBounds(data.logs).firstLogAt)
  }, [data])

  const elapsed = useElapsed(startedAt)

  if (data === null) {
    return (
      <>
        <PageHeader title="Sessão" back backTo="/" backLabel="Treinos" />
        <div className="page page--flush">
          <EmptyState icon="🤔" title="Sessão não encontrada" />
        </div>
      </>
    )
  }

  if (!data) return <div className="page page--flush" />

  const {
    session,
    rows,
    logs,
    exercises,
    previousByKey,
    lastByBlock,
    lastByKey,
    suggestions,
    ratios,
  } = data

  const isRowSkipped = (row: Row) => skipped.has(row.item.id)
  const swappingRow = rows.find((row) => row.item.id === swappingItemId)

  const totalPlanned = rows
    .filter((row) => !isRowSkipped(row))
    .reduce(
      (sum, row) => sum + row.blocks.reduce((acc, block) => acc + setCountOf(block), 0),
      0,
    )

  const isExerciseDone = (row: Row) =>
    row.blocks.length > 0 && row.blocks.every(isBlockDone)

  /** Séries já registradas deste exercício nesta sessão. */
  const logsOf = (row: Row) =>
    logs.filter((log) => row.blocks.some((block) => block.id === log.blockId))

  /**
   * Numerador do contador. Não é `logs.length` porque o denominador desconta os
   * pulados: contar séries de um exercício que saiu da conta daria um "2 de 10"
   * sem par — ou um numerador maior que o total.
   */
  const totalDone = rows
    .filter((row) => !isRowSkipped(row))
    .reduce((sum, row) => sum + logsOf(row).length, 0)

  /**
   * As extras contam a partir do que está na tela, não do planejado: depois de
   * reabrir a sessão, uma extra já registrada aparece sem estar em `extraSets`.
   */
  function addExtraSet(block: SetBlock) {
    const extra = setCountOf(block) + 1 - block.sets
    setExtraSets((current) => ({ ...current, [block.id]: extra }))
  }

  /**
   * Só a última linha sai, e só se estiver além do planejado: as séries são
   * guardadas pela posição, e tirar uma do meio renumeraria as seguintes.
   */
  function removeLastSet(block: SetBlock) {
    const count = setCountOf(block)
    if (count <= block.sets) return

    const index = count - 1
    const log = logs.find((entry) => entry.blockId === block.id && entry.setIndex === index)
    if (log) void deleteSetLog(log.id)

    // A linha volta vazia se for pedida de novo, sem o que se digitou nela.
    const key = rowKey(block.id, index)
    const without = <T,>(record: Record<string, T>) => {
      const next = { ...record }
      delete next[key]
      return next
    }
    setDrafts(without)
    setOpenNotes(without)
    setMarks(without)
    setExtraSets((current) => ({ ...current, [block.id]: index - block.sets }))
  }

  /**
   * Troca (ou desfaz a troca) só nesta sessão. O que foi digitado e ainda não
   * concluído sai junto: era a carga do planejado, e o campo precisa voltar com
   * o histórico de quem entra. As séries concluídas ficam como foram feitas.
   */
  function changeSwap(row: Row, swap: SessionSwap | null) {
    const pending = new Set(
      row.blocks.flatMap((block) =>
        Array.from({ length: setCountOf(block) }, (_, index) => index)
          .filter(
            (index) =>
              !logs.some((log) => log.blockId === block.id && log.setIndex === index),
          )
          .map((index) => rowKey(block.id, index)),
      ),
    )
    const without = <T,>(record: Record<string, T>) =>
      Object.fromEntries(Object.entries(record).filter(([key]) => !pending.has(key)))

    setDrafts(without)
    setMarks(without)
    setOutcomes((current) => {
      const next = { ...current }
      delete next[row.item.id]
      return next
    })
    void setItemSwap(session.id, row.item.id, swap)
  }

  /** Pular é decisão de percurso, não exclusão: o que já foi feito continua. */
  function toggleSkip(row: Row) {
    void setItemSkipped(session.id, row.item.id, !isRowSkipped(row))
  }

  const currentBlockId = current?.blockId

  const isBlockOpen = (block: SetBlock) =>
    openBlocks[block.id] ?? block.id === currentBlockId

  const isExerciseOpen = (row: Row) =>
    openExercises[row.item.id] ?? !isExerciseDone(row)

  /** Resumo do bloco fechado: "42,5 kg × 10, 10" ou "1:00, 0:45". */
  function summarize(block: SetBlock): string {
    const blockLogs = logs
      .filter((log) => log.blockId === block.id)
      .sort((a, b) => a.setIndex - b.setIndex)

    if (blockLogs.length === 0) return 'nada registrado'

    if (block.target.kind === 'cardio') {
      const parts = blockLogs.map((log) => formatCardioLog(log))
      // 25 tiros iguais viram "25 × 30s", e não uma parede de "30s · 30s".
      if (parts.length > 1 && parts.every((part) => part === parts[0])) {
        return `${parts.length} × ${parts[0]}`
      }
      return parts.join(' · ')
    }

    if (block.target.kind === 'time') {
      return blockLogs.map((log) => formatSeconds(log.seconds ?? 0)).join(', ')
    }

    const weights = [...new Set(blockLogs.map((log) => log.weight ?? 0))]
    const reps = blockLogs.map((log) => log.reps ?? 0).join(', ')

    return weights.length === 1
      ? `${formatWeight(weights[0])} × ${reps}`
      : blockLogs.map((log) => `${formatWeight(log.weight)} × ${log.reps ?? 0}`).join(' · ')
  }

  async function handleLeave() {
    // Entrou por engano e não registrou nada: não deixa sessão fantasma na home.
    if (sessionId && logs.length === 0) await discardSession(sessionId)
    navigate('/')
  }

  /** Passo de carga do exercício; ausente vale o padrão de 2,5 kg. */
  const stepOf = (row: Row) => row.exercise.weightStep ?? DEFAULT_WEIGHT_STEP

  /**
   * A escada proposta para o exercício: move a âncora (working set) e recalcula
   * feeders e aquecimento em cima dela. `delta` de 0 apenas endireita a escada.
   */
  function proposalFor(row: Row, suggestion: ProgressionSuggestion, delta: number) {
    // O incremento escolhido é também a unidade de arredondamento: escolher +1
    // e receber feeders em múltiplos de 2,5 seria incoerente. Delta 0 (ajuste de
    // escada) cai no passo do exercício.
    const step = Math.abs(delta) || stepOf(row)
    const anchor = suggestion.anchor + delta
    return buildLadder(row.blocks, suggestion.previous, anchor, step, ratios)
  }

  /**
   * Escreve a escada nos campos da sessão. Nada vai para o banco aqui. Num
   * aumento, as repetições voltam ao mínimo da faixa onde a carga subiu — mas
   * não nas séries já concluídas, que guardam o que foi feito de verdade.
   */
  function applyLadder(row: Row, entries: LadderEntry[], increase: boolean) {
    setDrafts((current) => {
      const next = { ...current }
      for (const entry of entries) {
        const value = toInput(entry.to)
        const reps = increase ? repsAfterIncrease(entry) : undefined
        for (let index = 0; index < setCountOf(entry.block); index += 1) {
          const key = rowKey(entry.block.id, index)
          const done = logs.some(
            (log) => log.blockId === entry.block.id && log.setIndex === index,
          )
          next[key] = {
            ...next[key],
            weight: value,
            ...(reps !== undefined && !done ? { reps: toInput(reps) } : {}),
          }
        }
      }
      return next
    })
    setOutcomes((current) => ({ ...current, [row.item.id]: 'aplicada' }))
  }

  /**
   * As marcas manuais de subir ou diminuir valem quando não há sugestão
   * automática ou quando ela foi dispensada. A automática tem prioridade: enquanto está na
   * tela, as marcas esperam; aplicada, quem manda são as cargas dela. Numa
   * troca temporária não valem: ela não mexe em carga.
   */
  const marksApply = (row: Row) =>
    !row.swapped &&
    (!suggestions.has(row.item.id) || outcomes[row.item.id] === 'dispensada')

  /**
   * O histórico que preenche o bloco. A execução mais recente do exercício
   * manda, venha do treino que vier — o bloco é reencontrado lá pelo papel que
   * exerce. O histórico do próprio bloco cobre o que ela não tem: um back-off
   * que só existe neste treino, por exemplo.
   */
  function historyOf(row: Row, block: SetBlock) {
    const previous = previousByKey.get(row.key)
    const fromRole = previous?.byRole.get(blockRole(block, row.blocks))
    return {
      previous,
      history: fromRole ?? lastByBlock.get(`${block.id}|${row.key}`),
      fromOtherWorkout: !!fromRole && !previous?.sameWorkout,
    }
  }

  /** Séries que a pessoa marcou da última vez neste exercício, por direção. */
  function markedLastTime(row: Row): Record<NextLoad, number> {
    const count = { subir: 0, diminuir: 0 }
    for (const block of row.blocks) {
      if (block.target.kind === 'cardio') continue
      for (const log of historyOf(row, block).history?.bySetIndex.values() ?? []) {
        const mark = nextLoadOf(log)
        if (mark) count[mark] += 1
      }
    }
    return count
  }

  /**
   * "Também há 1 série marcada para subir e 2 para diminuir…". Sem "você
   * marcou": o ↓ dos blocos de preparo pode ter sido aceso sozinho.
   */
  function describeWaitingMarks({ subir, diminuir }: Record<NextLoad, number>): string {
    const series = (n: number) => (n === 1 ? '1 série marcada' : `${n} séries marcadas`)
    const partes = [
      ...(subir > 0 ? [`${series(subir)} para subir`] : []),
      ...(diminuir > 0 ? [`${subir > 0 ? diminuir : series(diminuir)} para diminuir`] : []),
    ]
    const seta = subir > 0 && diminuir > 0 ? '↕' : subir > 0 ? '↑' : '↓'
    const vale = subir + diminuir === 1 ? 'Ela vale' : 'Elas valem'
    return `${seta} Também há ${partes.join(' e ')}. ${vale} se tocar em "Agora não".`
  }

  async function handleFinish() {
    if (!sessionId) return
    const result = await finishSession(sessionId)
    navigate(result === 'finished' ? `/historico/${sessionId}` : '/', { replace: true })
  }

  /** Exercícios com séries faltando, para o aviso dizer o que ficou pendente. */
  const pending = rows
    .filter((row) => !isRowSkipped(row))
    .map((row) => {
      const planned = row.blocks.reduce((sum, block) => sum + setCountOf(block), 0)
      const done = row.blocks.reduce(
        (sum, block) => sum + logs.filter((log) => log.blockId === block.id).length,
        0,
      )
      return { name: exerciseLabel(row.exercise, row.variantId), planned, done }
    })
    .filter((row) => row.done < row.planned)

  function requestFinish() {
    if (pending.length === 0) void handleFinish()
    else setConfirmFinish(true)
  }

  return (
    <>
      <PageHeader
        title={session.workoutName}
        subtitle={`${totalDone} de ${totalPlanned} séries registradas${
          startedAt !== undefined ? ` · ${formatDuration(elapsed)}` : ''
        }`}
        back
        backLabel="Treinos"
        onBack={() => void handleLeave()}
        action={
          <button
            type="button"
            className="btn btn--sm btn--primary"
            onClick={requestFinish}
          >
            Finalizar
          </button>
        }
      />

      <div className="page page--flush">
        {rows.length === 0 && (
          <EmptyState
            icon="📭"
            title="Treino sem exercícios"
            description="Adicione exercícios ao treino antes de registrar uma sessão."
          />
        )}

        <div className="stack">
          {rows.map((row) => {
            const { item, exercise, blocks } = row
            const suggestion = suggestions.get(item.id)
            const marcadas = markedLastTime(row)
            const label = exerciseLabel(exercise, row.variantId)

            const done = isExerciseDone(row)
            const expanded = isExerciseOpen(row)
            const rowSkipped = isRowSkipped(row)

            return (
              <section
                key={item.id}
                className="card"
              >
                <div className="row row--between">
                  <button
                    type="button"
                    className="collapse-head"
                    aria-expanded={expanded}
                    onClick={() =>
                      setOpenExercises((current) => ({
                        ...current,
                        [item.id]: !expanded,
                      }))
                    }
                  >
                    <span className={expanded ? 'caret is-open' : 'caret'}>›</span>
                    <ExercisePhoto photo={exercise.photo} name={exercise.name} />
                    <span className="card__title">{label}</span>
                    {rowSkipped ? (
                      <span className="chip">pulado</span>
                    ) : (
                      done && <span className="chip chip--accent">concluído</span>
                    )}
                  </button>
                  <div className="row" style={{ gap: 2 }}>
                    {(row.swapped || canSwap(row.planned, exercises)) && (
                      <button
                        type="button"
                        className={
                          row.swapped
                            ? 'btn btn--icon btn--ghost is-active'
                            : 'btn btn--icon btn--ghost'
                        }
                        aria-label={`Trocar ${label} só hoje`}
                        onClick={() => setSwappingItemId(item.id)}
                      >
                        <SwapIcon />
                      </button>
                    )}
                    <button
                      type="button"
                      className={
                        rowSkipped ? 'btn btn--icon btn--ghost is-active' : 'btn btn--icon btn--ghost'
                      }
                      aria-label={
                        rowSkipped ? `Desfazer pular ${exercise.name}` : `Pular ${exercise.name}`
                      }
                      onClick={() => toggleSkip(row)}
                    >
                      <SkipIcon />
                    </button>
                    {exercise.videoUrl && (
                      <button
                        type="button"
                        className="btn btn--icon btn--ghost"
                        aria-label={`Ver vídeo de ${exercise.name}`}
                        onClick={() => openExternal(exercise.videoUrl!)}
                      >
                        <VideoIcon />
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn--icon btn--ghost"
                      aria-label={`Ver evolução de ${exercise.name}`}
                      onClick={() =>
                        navigate(`/exercicios/${exercise.id}`, {
                          state: {
                            from: `/sessao/${session.id}`,
                            label: 'Treino',
                            variantId: row.variantId,
                          },
                        })
                      }
                    >
                      <ChartIcon />
                    </button>
                  </div>
                </div>

                {!rowSkipped && row.swapped && (
                  <div className="swap-note">
                    <span>
                      Troca de hoje · no lugar de{' '}
                      <strong>{exerciseLabel(row.planned, row.plannedVariantId)}</strong>
                    </span>
                    <button
                      type="button"
                      className="btn btn--sm btn--ghost"
                      onClick={() => changeSwap(row, null)}
                    >
                      Desfazer
                    </button>
                  </div>
                )}

                {/* A Arena mede a forma padrão do exercício: o rival e a carga
                    para vencê-lo não dizem nada sobre os halteres nem sobre o
                    equivalente de um dia. */}
                {!rowSkipped &&
                  expanded &&
                  !row.swapped &&
                  row.variantId === defaultVariantId(exercise) && (
                    <RivalLine exercise={exercise} sessionId={session.id} blocks={blocks} />
                  )}

                {rowSkipped && (
                  <p className="hint" style={{ margin: '4px 0 0 22px' }}>
                    {logsOf(row).length === 0
                      ? 'Pulado nesta sessão.'
                      : logsOf(row).length === 1
                        ? 'Pulado — a série já registrada continua no histórico.'
                        : `Pulado — as ${logsOf(row).length} séries já registradas continuam no histórico.`}
                  </p>
                )}

                {!rowSkipped && !expanded && (
                  <p className="hint" style={{ margin: '4px 0 0 22px' }}>
                    {blocks.filter(isBlockDone).length} de {blocks.length} blocos feitos
                  </p>
                )}

                {!rowSkipped && expanded && suggestion && !outcomes[item.id] && (
                  <>
                    <SuggestionBanner
                      suggestion={suggestion}
                      step={stepOf(row)}
                      preview={(delta) => proposalFor(row, suggestion, delta)}
                      blocks={blocks}
                      onApply={(entries) => applyLadder(row, entries, suggestion.kind === 'subir')}
                      onDismiss={() =>
                        setOutcomes((current) => ({
                          ...current,
                          [item.id]: 'dispensada',
                        }))
                      }
                    />
                    {/* Sem isto as marcas somem sem explicação enquanto a
                        sugestão está na tela. */}
                    {marcadas.subir + marcadas.diminuir > 0 && (
                      <p
                        className={
                          marcadas.subir === 0 ? 'hint set-bump is-down' : 'hint set-bump'
                        }
                        style={{ margin: '6px 0 0' }}
                      >
                        {describeWaitingMarks(marcadas)}
                      </p>
                    )}
                  </>
                )}

                {!rowSkipped && expanded && blocks.length === 0 && (
                  <p className="hint">
                    Este exercício não tem blocos configurados. Edite o treino para
                    montá-los.
                  </p>
                )}

                {!rowSkipped && expanded && blocks.map((block) => {
                  const isTimeRow = block.target.kind === 'time'
                  const isCardioRow = block.target.kind === 'cardio'
                  const cardioFields = exercise.cardioFields ?? DEFAULT_CARDIO_FIELDS
                  // Piso que acende o ↓ sozinho; só em aquecimento, feeder e back-off.
                  const floor = autoDecreaseFloor(block)

                  const { previous, history, fromOtherWorkout } = historyOf(row, block)

                  const last = history?.heaviest
                  const fallback = lastByKey.get(row.key)
                  const rest = formatRest(block)
                  const plan = blockPlanParts(block)
                  const blockLogs = logs.filter((log) => log.blockId === block.id)

                  // Só entra em cena onde não há histórico daquela posição: aí
                  // o peso digitado numa série desce para as seguintes.
                  let carryWeight = toInput((last ?? fallback)?.weight)

                  const blockDone = isBlockDone(block)
                  const blockOpen = isBlockOpen(block)

                  const hiit = isCardioRow && isHiitBlock(block)
                  const hiitWork =
                    block.target.kind === 'cardio' ? (block.target.seconds ?? 0) : 0
                  const showCardioRows = !hiit || (openHiitRows[block.id] ?? false)

                  const cardioTargetOf = (field: CardioField) => {
                    if (block.target.kind !== 'cardio') return undefined
                    switch (field) {
                      case 'seconds':
                        return block.target.seconds
                      case 'distance':
                        return block.target.distance
                      case 'speed':
                        return block.target.speed
                      case 'incline':
                        return block.target.incline
                      case 'resistance':
                        return block.target.resistance
                      default:
                        return undefined
                    }
                  }

                  // Vale o que foi digitado, depois o registrado, depois o
                  // prescrito e por fim o mesmo trecho da última vez.
                  const cardioValuesOf = (setIndex: number, log: SetLog | undefined) => {
                    const draft = drafts[rowKey(block.id, setIndex)] ?? {}
                    const before = history?.bySetIndex.get(setIndex)
                    const values: CardioDraft = {}
                    for (const field of cardioFields) {
                      values[field] =
                        draft[field] ??
                        (log
                          ? toInput(log[field])
                          : toInput(cardioTargetOf(field) ?? before?.[field]))
                    }
                    return values
                  }

                  const persistCardio = (
                    setIndex: number,
                    existing: SetLog | undefined,
                    override: CardioDraft = {},
                  ) => {
                    const values = { ...cardioValuesOf(setIndex, existing), ...override }
                    const note = drafts[rowKey(block.id, setIndex)]?.note ?? existing?.note ?? ''
                    return saveSetLog({
                      id: existing?.id,
                      sessionId: session.id,
                      exerciseId: exercise.id,
                      variantId: row.variantId,
                      swapped: row.swapped,
                      workoutItemId: item.id,
                      blockId: block.id,
                      setIndex,
                      seconds: parseNumber(values.seconds ?? ''),
                      distance: parseNumber(values.distance ?? ''),
                      speed: parseNumber(values.speed ?? ''),
                      incline: parseNumber(values.incline ?? ''),
                      resistance: parseNumber(values.resistance ?? ''),
                      heartRate: parseNumber(values.heartRate ?? ''),
                      calories: parseNumber(values.calories ?? ''),
                      note,
                    })
                  }

                  return (
                    <div
                      key={block.id}
                      className={`block block--${block.kind}`}
                      ref={(node) => {
                        blockRefs.current[block.id] = node
                      }}
                    >
                      <div className="row row--between">
                        <button
                          type="button"
                          className="collapse-head"
                          aria-expanded={blockOpen}
                          onClick={() =>
                            setOpenBlocks((current) => ({
                              ...current,
                              [block.id]: !blockOpen,
                            }))
                          }
                        >
                          <span className={blockOpen ? 'caret is-open' : 'caret'}>›</span>
                          <span className="block__title">
                            {formatBlockLabel(block, blocks)}
                          </span>
                          {blockDone && <CheckIcon className="block__check" />}
                        </button>
                        <button
                          type="button"
                          className="btn btn--icon btn--ghost"
                          aria-label={`Editar ${formatBlockLabel(block, blocks)}`}
                          onClick={() => setEditingBlock({ block, exercise })}
                        >
                          <NoteIcon />
                        </button>
                      </div>

                      {!blockOpen ? (
                        <div className="block__meta" style={{ marginLeft: 22 }}>
                          {blockDone
                            ? summarize(block)
                            : `${blockLogs.length} de ${setCountOf(block)} · ${formatBlockPlan(block)}`}
                        </div>
                      ) : (
                        <>
                      <div className="block__meta">
                        {plan.prefix && `${plan.prefix} `}
                        <strong>{plan.target}</strong>
                        {rest && (
                          <>
                            {' · intervalo '}
                            <strong>{rest}</strong>
                          </>
                        )}
                      </div>
                      {block.note && <div className="block__hint">{block.note}</div>}
                      <div className="block__hint">
                        {last ? (
                          <>
                            {`Último: ${formatWeight(last.weight)}${
                              last.reps ? ` × ${last.reps}` : ''
                            }${last.seconds ? ` · ${formatSeconds(last.seconds)}` : ''}`}
                            {/* De onde veio a carga, quando não foi daqui. */}
                            {fromOtherWorkout &&
                              previous &&
                              ` · ${previous.workoutName}, ${formatRelativeDay(previous.startedAt)}`}
                          </>
                        ) : row.swapped ? (
                          `Primeira vez de ${label} neste bloco.`
                        ) : (
                          'Primeira vez registrando este bloco.'
                        )}
                      </div>

                      {!isCardioRow && (
                        <div className={isTimeRow ? 'set-heads set-heads--time' : 'set-heads'}>
                          <span />
                          {/* "Peso (kg)" quebrava em duas linhas desde que as
                              setas de carga estreitaram a coluna. */}
                          <span>Kg</span>
                          <span>{isTimeRow ? 'Tempo (s)' : 'Reps'}</span>
                          <span />
                          <span />
                          <span />
                          <span />
                        </div>
                      )}

                      {isCardioRow && hiit && (
                        <>
                          <HiitRunner
                            work={hiitWork}
                            rest={block.restSeconds ?? 0}
                            total={setCountOf(block)}
                            pending={Array.from(
                              { length: setCountOf(block) },
                              (_, index) => index,
                            ).filter(
                              (index) => !blockLogs.some((log) => log.setIndex === index),
                            )}
                            run={hiitRuns[block.id]}
                            onRunChange={(run) =>
                              setHiitRuns((current) => {
                                const next = { ...current }
                                if (run) next[block.id] = run
                                else delete next[block.id]
                                return next
                              })
                            }
                            onRoundDone={(setIndex) => {
                              // Concluído na mão no meio da rodada: fica como está.
                              if (blockLogs.some((log) => log.setIndex === setIndex)) return
                              void persistCardio(setIndex, undefined, {
                                seconds: String(hiitWork),
                              })
                            }}
                          />
                          <button
                            type="button"
                            className="btn btn--sm btn--ghost"
                            style={{ marginTop: 8 }}
                            aria-expanded={showCardioRows}
                            onClick={() =>
                              setOpenHiitRows((current) => ({
                                ...current,
                                [block.id]: !showCardioRows,
                              }))
                            }
                          >
                            {showCardioRows
                              ? 'Esconder os tiros'
                              : `Ver os tiros um a um · ${blockLogs.length} de ${setCountOf(block)}`}
                          </button>
                        </>
                      )}

                      {isCardioRow &&
                        showCardioRows &&
                        Array.from({ length: setCountOf(block) }, (_, setIndex) => {
                          const key = rowKey(block.id, setIndex)
                          const log = blockLogs.find((entry) => entry.setIndex === setIndex)
                          const values = cardioValuesOf(setIndex, log)
                          const noteValue = drafts[key]?.note ?? log?.note ?? ''

                          return (
                            <CardioSetRow
                              key={key}
                              setIndex={setIndex}
                              block={block}
                              fields={cardioFields}
                              values={values}
                              done={!!log}
                              noteValue={noteValue}
                              noteOpen={openNotes[key] || noteValue.length > 0}
                              onChange={(field, value) => patchDraft(key, { [field]: value })}
                              onFieldBlur={() => log && void persistCardio(setIndex, log)}
                              onToggleDone={() => {
                                if (log) void deleteSetLog(log.id)
                                else void persistCardio(setIndex, undefined)
                              }}
                              onToggleNote={() =>
                                setOpenNotes((current) => ({ ...current, [key]: !current[key] }))
                              }
                              onNoteChange={(value) => patchDraft(key, { note: value })}
                              onNoteBlur={() => log && void persistCardio(setIndex, log)}
                            />
                          )
                        })}

                      {!isCardioRow &&
                        Array.from({ length: setCountOf(block) }, (_, setIndex) => {
                        const key = rowKey(block.id, setIndex)
                        const log = blockLogs.find((entry) => entry.setIndex === setIndex)
                        const draft = drafts[key] ?? {}

                        // A mesma posição na última sessão manda: a 2ª série
                        // volta com o peso da 2ª série, não com o da última.
                        const before = history?.bySetIndex.get(setIndex)

                        // Marcada da última vez para subir ou diminuir: volta
                        // com um passo do aparelho a mais ou a menos. Só até ser
                        // concluída — dali em diante o que vale é o registrado.
                        const lastMark =
                          !log && marksApply(row) ? nextLoadOf(before) : undefined
                        const adjusted =
                          lastMark && before?.weight !== undefined && before.weight > 0
                            ? Number(
                                (
                                  before.weight +
                                  (lastMark === 'subir' ? stepOf(row) : -stepOf(row))
                                ).toFixed(2),
                              )
                            : undefined
                        // Com a carga de um passo só não há o que diminuir: a
                        // série volta com o peso de antes e só o aviso fica.
                        const adjustedWeight =
                          adjusted !== undefined && adjusted > 0 ? adjusted : undefined

                        const weightValue =
                          draft.weight ??
                          (log
                            ? toInput(log.weight)
                            : (toInput(adjustedWeight ?? before?.weight) || carryWeight))
                        // Vindo de outro treino, a carga se aproveita mas as reps
                        // não: o mesmo exercício pode ser 5–6 lá e 10–12 aqui,
                        // então quem manda é o alvo deste bloco.
                        const repsValue =
                          draft.reps ??
                          (log
                            ? toInput(log.reps)
                            : toInput(
                                fromOtherWorkout
                                  ? targetReps(block.target)
                                  : (before?.reps ?? last?.reps ?? targetReps(block.target)),
                              ))
                        const secondsValue =
                          draft.seconds ??
                          (log ? toInput(log.seconds) : toInput(targetSeconds(block.target)))
                        const noteValue = draft.note ?? log?.note ?? ''
                        // A marca desta sessão, para a próxima vez.
                        const touched = marks[key]
                        const mark = touched === undefined ? nextLoadOf(log) : (touched ?? undefined)

                        carryWeight = weightValue

                        // Aquecimento, feeder e back-off que ficam abaixo do piso
                        // ganham o ↓ sozinhos, como se a seta tivesse sido
                        // tocada. Só quando as reps cruzam o piso — ao concluir,
                        // ou ao corrigi-las depois —, senão regravar a observação
                        // reacenderia um ↓ que a pessoa apagou. Corrigir para
                        // cima do piso apaga o ↓ pelo mesmo motivo. E o que foi
                        // escolhido na mão nesta tela sempre vence.
                        const withAutoDecrease = (existing: SetLog | undefined) => {
                          const current = mark ?? null
                          if (
                            row.swapped ||
                            floor === undefined ||
                            isTimeRow ||
                            touched !== undefined
                          ) {
                            return current
                          }
                          const reps = parseNumber(repsValue)
                          const wasBelow = existing?.reps !== undefined && existing.reps < floor
                          const isBelow = reps !== undefined && reps < floor
                          if (isBelow && !wasBelow && current === null) return 'diminuir'
                          if (!isBelow && wasBelow && current === 'diminuir') return null
                          return current
                        }

                        // Todo salvamento leva a marca: sair do campo de peso
                        // regrava a série e, sem ela, apagaria o ↑ ou o ↓.
                        // `null` tira a marca: com `undefined` o padrão do
                        // parâmetro entraria e regravaria a marca de agora.
                        const persist = (
                          existing: SetLog | undefined,
                          nextLoad: NextLoad | null = withAutoDecrease(existing),
                        ) =>
                          saveSetLog({
                            id: existing?.id,
                            sessionId: session.id,
                            exerciseId: exercise.id,
                            variantId: row.variantId,
                            swapped: row.swapped,
                            workoutItemId: item.id,
                            blockId: block.id,
                            setIndex,
                            weight: parseNumber(weightValue),
                            reps: isTimeRow ? undefined : parseNumber(repsValue),
                            seconds: isTimeRow ? parseNumber(secondsValue) : undefined,
                            note: noteValue,
                            nextLoad: nextLoad ?? undefined,
                          })

                        // Tocar na seta acesa tira a marca; na outra, troca a
                        // direção — as duas nunca ficam ligadas juntas.
                        const toggleMark = (direction: NextLoad) => {
                          const next = mark === direction ? null : direction
                          setMarks((current) => ({ ...current, [key]: next }))
                          if (log) void persist(log, next)
                        }

                        const noteOpen = openNotes[key] || noteValue.length > 0

                        return (
                          <div key={key}>
                            <div
                              className={[
                                'set-row',
                                isTimeRow ? 'set-row--time' : '',
                                log ? 'is-done' : '',
                              ]
                                .filter(Boolean)
                                .join(' ')}
                            >
                              <span className="set-row__index">{setIndex + 1}</span>

                              <input
                                className={[
                                  'input input--center',
                                  lastMark ? 'input--bump' : '',
                                  lastMark === 'diminuir' ? 'is-down' : '',
                                ]
                                  .filter(Boolean)
                                  .join(' ')}
                                inputMode="decimal"
                                placeholder="—"
                                aria-label={`Peso da série ${setIndex + 1}`}
                                value={weightValue}
                                onChange={(event) =>
                                  patchDraft(key, { weight: event.target.value })
                                }
                                onBlur={() => log && void persist(log)}
                              />

                              {isTimeRow ? (
                                <TimerCell
                                  targetSeconds={targetSeconds(block.target) ?? 60}
                                  value={secondsValue}
                                  onChange={(value) => patchDraft(key, { seconds: value })}
                                />
                              ) : (
                                <input
                                  className="input input--center"
                                  inputMode="numeric"
                                  placeholder="—"
                                  aria-label={`Repetições da série ${setIndex + 1}`}
                                  value={repsValue}
                                  onChange={(event) =>
                                    patchDraft(key, { reps: event.target.value })
                                  }
                                  onBlur={() => log && void persist(log)}
                                />
                              )}

                              <button
                                type="button"
                                className={log ? 'check-btn is-done' : 'check-btn'}
                                aria-label={
                                  log
                                    ? `Desfazer série ${setIndex + 1}`
                                    : `Concluir série ${setIndex + 1}`
                                }
                                aria-pressed={!!log}
                                onClick={() => {
                                  if (log) void deleteSetLog(log.id)
                                  else void persist(undefined)
                                }}
                              >
                                <CheckIcon />
                              </button>

                              <button
                                type="button"
                                className={
                                  noteValue ? 'note-btn has-note' : 'note-btn'
                                }
                                aria-label={`Observação da série ${setIndex + 1}`}
                                aria-expanded={noteOpen}
                                onClick={() =>
                                  setOpenNotes((current) => ({
                                    ...current,
                                    [key]: !current[key],
                                  }))
                                }
                              >
                                <NoteIcon />
                              </button>

                              {/* Troca de um dia não mexe em carga: sem setas, as
                                  colunas ficam vazias para o grid não andar. */}
                              {row.swapped ? (
                                <>
                                  <span />
                                  <span />
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    className={mark === 'subir' ? 'bump-btn is-active' : 'bump-btn'}
                                    aria-label={
                                      mark === 'subir'
                                        ? `Não subir a carga da série ${setIndex + 1} na próxima vez`
                                        : `Subir a carga da série ${setIndex + 1} na próxima vez`
                                    }
                                    aria-pressed={mark === 'subir'}
                                    onClick={() => toggleMark('subir')}
                                  >
                                    <ArrowUpIcon />
                                  </button>

                                  <button
                                    type="button"
                                    className={
                                      mark === 'diminuir'
                                        ? 'bump-btn bump-btn--down is-active'
                                        : 'bump-btn bump-btn--down'
                                    }
                                    aria-label={
                                      mark === 'diminuir'
                                        ? `Não diminuir a carga da série ${setIndex + 1} na próxima vez`
                                        : `Diminuir a carga da série ${setIndex + 1} na próxima vez`
                                    }
                                    aria-pressed={mark === 'diminuir'}
                                    onClick={() => toggleMark('diminuir')}
                                  >
                                    <ArrowDownIcon />
                                  </button>
                                </>
                              )}
                            </div>

                            {lastMark === 'subir' && (
                              <div className="set-bump">
                                {adjustedWeight !== undefined
                                  ? `↑ Você marcou para subir · antes ${formatWeight(before?.weight)}`
                                  : '↑ Você marcou para subir a carga desta série'}
                              </div>
                            )}

                            {lastMark === 'diminuir' && (
                              <div className="set-bump is-down">
                                {`↓ ${
                                  // Abaixo do piso, o ↓ pode ter sido aceso
                                  // sozinho: dizer o motivo, não "você marcou".
                                  floor !== undefined &&
                                  before?.reps !== undefined &&
                                  before.reps < floor
                                    ? `Abaixo do mínimo da última vez (${before.reps} reps)`
                                    : 'Você marcou para diminuir'
                                }${
                                  adjustedWeight !== undefined
                                    ? ` · antes ${formatWeight(before?.weight)}`
                                    : ''
                                }`}
                              </div>
                            )}

                            {mark === 'subir' && (
                              <div className="set-bump">
                                {`↑ Na próxima vez: +${formatWeight(stepOf(row))} nesta série`}
                              </div>
                            )}

                            {mark === 'diminuir' && (
                              <div className="set-bump is-down">
                                {floor !== undefined &&
                                log?.reps !== undefined &&
                                log.reps < floor
                                  ? `↓ Abaixo do mínimo (${log.reps} de ${floor}) · próxima vez −${formatWeight(stepOf(row))}`
                                  : `↓ Na próxima vez: −${formatWeight(stepOf(row))} nesta série`}
                              </div>
                            )}

                            {noteOpen && (
                              <input
                                className="input set-note"
                                value={noteValue}
                                placeholder="Observação da série"
                                aria-label={`Texto da observação da série ${setIndex + 1}`}
                                onChange={(event) =>
                                  patchDraft(key, { note: event.target.value })
                                }
                                onBlur={() => log && void persist(log)}
                              />
                            )}
                          </div>
                        )
                      })}

                      <div className="row" style={{ marginTop: 8, gap: 8, flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="btn btn--sm btn--ghost"
                          onClick={() => addExtraSet(block)}
                        >
                          <PlusIcon width={16} height={16} /> Série extra
                        </button>
                        {setCountOf(block) > block.sets && (
                          <button
                            type="button"
                            className="btn btn--sm btn--ghost"
                            aria-label={`Remover a série ${setCountOf(block)}`}
                            onClick={() => removeLastSet(block)}
                          >
                            <TrashIcon width={16} height={16} /> Remover série{' '}
                            {setCountOf(block)}
                          </button>
                        )}
                      </div>
                        </>
                      )}
                    </div>
                  )
                })}
              </section>
            )
          })}
        </div>

        {rows.length > 0 && (
          <div className="stack" style={{ marginTop: 22 }} ref={footerRef}>
            <button
              type="button"
              className="btn btn--block btn--primary"
              onClick={requestFinish}
            >
              Finalizar treino
            </button>
            <button
              type="button"
              className="btn btn--block btn--ghost"
              onClick={() => setConfirmDiscard(true)}
            >
              Descartar sessão
            </button>
          </div>
        )}
      </div>

      {confirmFinish && (
        <ConfirmDialog
          title="Finalizar incompleto?"
          message={`Faltam ${totalPlanned - totalDone} de ${totalPlanned} séries: ${pending
            .map((row) => `${row.name} (${row.done}/${row.planned})`)
            .join(', ')}.`}
          confirmLabel="Finalizar mesmo assim"
          cancelLabel="Continuar treinando"
          onCancel={() => setConfirmFinish(false)}
          onConfirm={() => {
            setConfirmFinish(false)
            void handleFinish()
          }}
        />
      )}

      {swappingRow && (
        <SwapModal
          planned={swappingRow.planned}
          plannedVariantId={swappingRow.plannedVariantId}
          current={{ exerciseId: swappingRow.exercise.id, variantId: swappingRow.variantId }}
          exercises={exercises}
          hasLogs={logsOf(swappingRow).length > 0}
          onClose={() => setSwappingItemId(null)}
          onPick={(swap) => {
            changeSwap(swappingRow, swap)
            setSwappingItemId(null)
          }}
        />
      )}

      {editingBlock && (
        // Muda o plano do bloco, não o que já foi registrado. Sem remover:
        // apagar um bloco no meio do treino é destrutivo demais para um toque.
        <SetBlockModal
          exercise={editingBlock.exercise}
          block={editingBlock.block}
          onClose={() => setEditingBlock(null)}
          onSave={async (form) => {
            await updateSetBlock(editingBlock.block.id, form)
            setEditingBlock(null)
          }}
        />
      )}

      {confirmDiscard && (
        <ConfirmDialog
          title="Descartar sessão"
          message="Tudo o que foi registrado nesta sessão será apagado. Os pesos anteriores continuam no histórico."
          confirmLabel="Descartar"
          danger
          onCancel={() => setConfirmDiscard(false)}
          onConfirm={async () => {
            if (sessionId) await discardSession(sessionId)
            navigate('/', { replace: true })
          }}
        />
      )}
    </>
  )
}
