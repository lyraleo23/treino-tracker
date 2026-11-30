import type { SetBlock } from '../db/db'

/**
 * Um treino HIIT inteiro numa ficha só: aquecimento, os tiros com descanso
 * entre eles e o desaquecimento. Vira três blocos comuns do exercício — nada
 * de tipo novo no banco —, e é o cronômetro de tiros da sessão que dá conta de
 * alternar tiro e descanso sem a pessoa tocar na tela.
 */
export interface HiitPlan {
  warmupMinutes: number
  rounds: number
  workSeconds: number
  restSeconds: number
  cooldownMinutes: number
}

export const HIIT_LEVELS: { id: string; name: string; plan: HiitPlan }[] = [
  {
    id: 'iniciante',
    name: 'Iniciante',
    plan: { warmupMinutes: 5, rounds: 10, workSeconds: 30, restSeconds: 60, cooldownMinutes: 3 },
  },
  {
    id: 'intermediario',
    name: 'Intermediário',
    plan: { warmupMinutes: 5, rounds: 12, workSeconds: 30, restSeconds: 30, cooldownMinutes: 3 },
  },
  {
    id: 'avancado',
    name: 'Avançado',
    plan: { warmupMinutes: 5, rounds: 25, workSeconds: 30, restSeconds: 15, cooldownMinutes: 3 },
  },
]

type BlockDraft = Omit<SetBlock, 'id' | 'workoutItemId' | 'order'>

/** Os blocos do plano, na ordem em que se fazem. Zero minutos some com o bloco. */
export function hiitBlocks(plan: HiitPlan): BlockDraft[] {
  const blocks: BlockDraft[] = []

  if (plan.warmupMinutes > 0) {
    blocks.push({
      kind: 'warmup',
      sets: 1,
      target: { kind: 'cardio', seconds: Math.round(plan.warmupMinutes * 60) },
      note: 'leve',
    })
  }

  blocks.push({
    kind: 'interval',
    label: 'Tiros',
    sets: Math.max(1, Math.round(plan.rounds)),
    target: { kind: 'cardio', seconds: Math.max(1, Math.round(plan.workSeconds)) },
    restSeconds: plan.restSeconds > 0 ? Math.round(plan.restSeconds) : undefined,
    note: 'intenso',
  })

  if (plan.cooldownMinutes > 0) {
    blocks.push({
      kind: 'interval',
      label: 'Desaquecimento',
      sets: 1,
      target: { kind: 'cardio', seconds: Math.round(plan.cooldownMinutes * 60) },
      note: 'caminhada leve',
    })
  }

  return blocks
}

/** Duração do plano inteiro, sem descanso depois do último tiro. */
export function hiitTotalSeconds(plan: HiitPlan): number {
  const rounds = Math.max(1, Math.round(plan.rounds))
  return (
    plan.warmupMinutes * 60 +
    rounds * plan.workSeconds +
    (rounds - 1) * Math.max(0, plan.restSeconds) +
    plan.cooldownMinutes * 60
  )
}

/**
 * Bloco que o cronômetro de tiros conduz: aeróbico, com várias séries de tempo
 * marcado e descanso entre elas. Vale também para o que foi montado na mão.
 */
export function isHiitBlock(block: SetBlock): boolean {
  return (
    block.target.kind === 'cardio' &&
    (block.target.seconds ?? 0) > 0 &&
    block.sets > 1 &&
    (block.restSeconds ?? 0) > 0
  )
}

/** Contagem antes do primeiro tiro, para dar tempo de subir a velocidade. */
export const HIIT_PREP_SECONDS = 5

export type HiitPhase =
  | { kind: 'prep'; remaining: number; length: number; completed: 0 }
  /** `index` é a posição na rodada (0 = primeiro tiro desta execução). */
  | { kind: 'work'; index: number; remaining: number; length: number; completed: number }
  /** Descanso depois do tiro `index`; o próximo é `index + 1`. */
  | { kind: 'rest'; index: number; remaining: number; length: number; completed: number }
  | { kind: 'done'; completed: number }

/**
 * Onde a execução está depois de `elapsed` segundos. Calculado a partir do
 * tempo decorrido, e não de ticks somados, pelo mesmo motivo do
 * `useCountdown`: o iOS congela os timers com a tela apagada.
 */
export function hiitPhaseAt(
  elapsed: number,
  rounds: number,
  work: number,
  rest: number,
  prep = HIIT_PREP_SECONDS,
): HiitPhase {
  if (elapsed < prep) {
    return { kind: 'prep', remaining: prep - elapsed, length: prep, completed: 0 }
  }

  const cycle = work + rest
  const into = elapsed - prep
  const index = Math.floor(into / cycle)
  if (index >= rounds) return { kind: 'done', completed: rounds }

  const within = into - index * cycle
  if (within < work) {
    return { kind: 'work', index, remaining: work - within, length: work, completed: index }
  }
  // Depois do último tiro não há descanso: acabou.
  if (index === rounds - 1) return { kind: 'done', completed: rounds }

  return {
    kind: 'rest',
    index,
    remaining: cycle - within,
    length: rest,
    completed: index + 1,
  }
}
