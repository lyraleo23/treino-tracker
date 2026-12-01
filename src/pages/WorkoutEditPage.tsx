import { useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import Dexie from 'dexie'
import { db, type Exercise } from '../db/db'
import {
  addSetBlocks,
  addWorkoutItem,
  copyWorkoutToProgram,
  deleteWorkout,
  deleteWorkoutItem,
  moveWorkoutItem,
  updateWorkout,
  type BlockPreset,
} from '../db/actions'
import { PageHeader } from '../components/PageHeader'
import { EmptyState } from '../components/EmptyState'
import { ConfirmDialog, Modal } from '../components/Modal'
import { ExercisePicker } from '../components/ExercisePicker'
import { WorkoutFormModal } from '../components/WorkoutFormModal'
import { HiitBuilderModal } from '../components/HiitBuilderModal'
import { hiitBlocks, type HiitPlan } from '../lib/hiit'
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, TrashIcon } from '../components/icons'
import { formatBlocksSummary } from '../lib/format'
import { defaultVariantId, exerciseLabel, resolveVariantId, variantsOf } from '../lib/variants'

export function WorkoutEditPage() {
  const { workoutId } = useParams<{ workoutId: string }>()
  const navigate = useNavigate()

  const [picking, setPicking] = useState(false)
  const [pendingExercise, setPendingExercise] = useState<Exercise | null>(null)
  /** Forma escolhida para o exercício que está entrando no treino. */
  const [pendingVariant, setPendingVariant] = useState<string | undefined>(undefined)
  /** O aeróbico que está entrando como HIIT; o construtor fica aberto sobre ele. */
  const [hiitExercise, setHiitExercise] = useState<Exercise | null>(null)
  const [removingItem, setRemovingItem] = useState<{ id: string; name: string } | null>(null)
  const [renaming, setRenaming] = useState(false)
  const [copying, setCopying] = useState(false)
  const [copiedTo, setCopiedTo] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const data = useLiveQuery(async () => {
    if (!workoutId) return null
    const workout = await db.workouts.get(workoutId)
    if (!workout) return null

    const items = await db.workoutItems
      .where('[workoutId+order]')
      .between([workoutId, Dexie.minKey], [workoutId, Dexie.maxKey])
      .toArray()

    const exercises = await db.exercises.bulkGet(items.map((i) => i.exerciseId))
    const rows = await Promise.all(
      items.map(async (item, index) => ({
        item,
        exercise: exercises[index],
        blocks: await db.setBlocks
          .where('[workoutItemId+order]')
          .between([item.id, Dexie.minKey], [item.id, Dexie.maxKey])
          .toArray(),
      })),
    )

    // Destinos possíveis da cópia: qualquer programa menos o que já a contém.
    const programs = (await db.programs.orderBy('order').toArray()).filter(
      (p) => p.id !== workout.programId,
    )

    return { workout, rows, programs }
  }, [workoutId])

  async function handleAdd(exercise: Exercise, preset?: BlockPreset) {
    if (!workoutId) return
    const itemId = await addWorkoutItem({
      workoutId,
      exerciseId: exercise.id,
      variantId: resolveVariantId(exercise, pendingVariant),
      preset,
    })
    setPendingExercise(null)
    // Sem modelo o exercício nasce vazio, então já abre a tela de montagem.
    if (!preset) navigate(`/treinos/${workoutId}/item/${itemId}`)
  }

  async function handleAddHiit(exercise: Exercise, plan: HiitPlan) {
    if (!workoutId) return
    const itemId = await addWorkoutItem({
      workoutId,
      exerciseId: exercise.id,
      variantId: resolveVariantId(exercise, pendingVariant),
    })
    await addSetBlocks(itemId, hiitBlocks(plan))
    setHiitExercise(null)
  }

  if (data === null) {
    return (
      <>
        <PageHeader title="Treino" back backTo="/" backLabel="Treinos" />
        <div className="page">
          <EmptyState icon="🤔" title="Treino não encontrado" />
        </div>
      </>
    )
  }

  if (!data) return <div className="page" />

  const { workout, rows, programs } = data

  return (
    <>
      <PageHeader
        title={workout.name}
        subtitle={`${rows.length} ${rows.length === 1 ? 'exercício' : 'exercícios'}${
          workout.outOfRotation ? ' · avulso' : ''
        }`}
        back
        backTo="/"
        backLabel="Treinos"
        action={
          <button
            type="button"
            className="btn btn--icon btn--primary"
            aria-label="Adicionar exercício"
            onClick={() => setPicking(true)}
          >
            <PlusIcon />
          </button>
        }
      />

      <div className="page">
        {rows.length === 0 ? (
          <EmptyState
            icon="➕"
            title="Treino vazio"
            description="Adicione os exercícios que fazem parte deste treino."
            action={
              <button
                type="button"
                className="btn btn--primary"
                onClick={() => setPicking(true)}
              >
                Adicionar exercício
              </button>
            }
          />
        ) : (
          <div className="stack">
            {rows.map(({ item, exercise, blocks }, index) => (
              <div key={item.id} className="card card--tight">
                <div className="row row--between">
                  <button
                    type="button"
                    className="list__main"
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                    onClick={() => navigate(`/treinos/${workoutId}/item/${item.id}`)}
                  >
                    <div className="list__name">
                      {exerciseLabel(exercise, resolveVariantId(exercise, item.variantId))}
                    </div>
                    <div className="list__meta">{formatBlocksSummary(blocks)}</div>
                  </button>
                  <div className="row" style={{ gap: 4 }}>
                    <button
                      type="button"
                      className="btn btn--icon btn--ghost"
                      aria-label="Mover para cima"
                      disabled={index === 0}
                      onClick={() => void moveWorkoutItem(item.id, -1)}
                    >
                      <ArrowUpIcon />
                    </button>
                    <button
                      type="button"
                      className="btn btn--icon btn--ghost"
                      aria-label="Mover para baixo"
                      disabled={index === rows.length - 1}
                      onClick={() => void moveWorkoutItem(item.id, 1)}
                    >
                      <ArrowDownIcon />
                    </button>
                    <button
                      type="button"
                      className="btn btn--icon btn--ghost"
                      aria-label="Remover do treino"
                      onClick={() =>
                        setRemovingItem({
                          id: item.id,
                          name: exercise?.name ?? 'este exercício',
                        })
                      }
                    >
                      <TrashIcon />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}

        <h2 className="section-title">Treino</h2>
        <div className="stack">
          <button
            type="button"
            className="btn btn--block"
            onClick={() => setRenaming(true)}
          >
            Editar treino
          </button>
          <button
            type="button"
            className="btn btn--block"
            onClick={() => setCopying(true)}
          >
            Copiar para outro programa
          </button>
          <button
            type="button"
            className="btn btn--block btn--danger"
            onClick={() => setConfirmDelete(true)}
          >
            Excluir treino
          </button>
          <p className="hint">
            Excluir o treino não apaga o histórico das sessões já realizadas.
          </p>
        </div>
      </div>

      {copying && (
        <Modal
          title="Copiar para outro programa"
          onClose={() => {
            setCopying(false)
            setCopiedTo(null)
          }}
          actions={
            <button
              type="button"
              className="btn btn--ghost btn--block"
              onClick={() => {
                setCopying(false)
                setCopiedTo(null)
              }}
            >
              Fechar
            </button>
          }
        >
          {programs.length === 0 ? (
            <p className="hint" style={{ marginTop: 0 }}>
              Não há outro programa para receber a cópia. Crie um na tela de Programas.
            </p>
          ) : (
            <>
              <p className="hint" style={{ marginTop: 0 }}>
                O plano é copiado inteiro — exercícios e blocos. O histórico não vem
                junto, mas as cargas da primeira sessão já vêm do que você levantou aqui.
              </p>
              <div className="stack">
                {programs.map((program) => (
                  <button
                    key={program.id}
                    type="button"
                    className="btn btn--block"
                    onClick={async () => {
                      await copyWorkoutToProgram(workout.id, program.id)
                      setCopiedTo(program.name)
                    }}
                  >
                    {program.name}
                    {program.archived === 0 && (
                      <span className="chip chip--accent" style={{ marginLeft: 6 }}>
                        ativo
                      </span>
                    )}
                  </button>
                ))}
              </div>
              {copiedTo && (
                <p className="hint">
                  <strong>{workout.name}</strong> copiado para {copiedTo}.
                </p>
              )}
            </>
          )}
        </Modal>
      )}

      {picking && (
        <ExercisePicker
          usedIds={rows.map(({ item }) => item.exerciseId)}
          onClose={() => setPicking(false)}
          onPick={(exercise) => {
            setPicking(false)
            setPendingExercise(exercise)
            setPendingVariant(defaultVariantId(exercise))
          }}
        />
      )}

      {pendingExercise && (
        <Modal
          title={pendingExercise.name}
          onClose={() => setPendingExercise(null)}
          actions={
            <button
              type="button"
              className="btn btn--ghost btn--block"
              onClick={() => setPendingExercise(null)}
            >
              Cancelar
            </button>
          }
        >
          {variantsOf(pendingExercise).length > 0 && (
            <div className="field" style={{ marginBottom: 12 }}>
              <span className="field__label">Forma de fazer</span>
              <div className="chip-grid">
                {variantsOf(pendingExercise).map((option) => (
                  <button
                    key={option.id}
                    type="button"
                    className={
                      option.id === pendingVariant ? 'chip-option is-active' : 'chip-option'
                    }
                    aria-pressed={option.id === pendingVariant}
                    onClick={() => setPendingVariant(option.id)}
                  >
                    {option.name}
                  </button>
                ))}
              </div>
            </div>
          )}
          <p className="hint" style={{ marginTop: 0 }}>
            Como montar os blocos de séries deste exercício?
          </p>
          <div className="stack">
            {pendingExercise.kind === 'cardio' ? (
              <>
                <button
                  type="button"
                  className="btn btn--block btn--primary"
                  onClick={() => {
                    // O construtor toma o lugar desta janela; cancelar volta a ela.
                    setHiitExercise(pendingExercise)
                    setPendingExercise(null)
                  }}
                >
                  HIIT
                  <span className="hint" style={{ marginLeft: 6 }}>
                    aquecimento, tiros e desaquecimento
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn--block"
                  onClick={() => void handleAdd(pendingExercise, 'cardioLadder')}
                >
                  Escada de trechos
                  <span className="hint" style={{ marginLeft: 6 }}>
                    4 trechos de 4 min
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn--block"
                  onClick={() => void handleAdd(pendingExercise, 'cardio')}
                >
                  Trecho único
                  <span className="hint" style={{ marginLeft: 6 }}>
                    20 min contínuos
                  </span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn--block btn--primary"
                  onClick={() => void handleAdd(pendingExercise, 'clusterFull')}
                >
                  Completo
                  <span className="hint" style={{ marginLeft: 6 }}>
                    aquecimento, 2 feeders, cluster e back-off
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn--block"
                  onClick={() => void handleAdd(pendingExercise, 'feederWorking')}
                >
                  Feeder + Working
                  <span className="hint" style={{ marginLeft: 6 }}>
                    2×5–6, 2×5–6, 2×8–10, 2×8–10
                  </span>
                </button>
                <button
                  type="button"
                  className="btn btn--block"
                  onClick={() =>
                    void handleAdd(
                      pendingExercise,
                      pendingExercise.kind === 'time' ? 'time' : 'simple',
                    )
                  }
                >
                  Simples
                  <span className="hint" style={{ marginLeft: 6 }}>
                    {pendingExercise.kind === 'time' ? '3 × 60s' : '3 × 8–12'}
                  </span>
                </button>
              </>
            )}
            <button
              type="button"
              className="btn btn--block"
              onClick={() => void handleAdd(pendingExercise)}
            >
              Montar do zero
            </button>
          </div>
        </Modal>
      )}

      {hiitExercise && (
        <HiitBuilderModal
          exerciseName={hiitExercise.name}
          onClose={() => {
            setPendingExercise(hiitExercise)
            setHiitExercise(null)
          }}
          onSave={(plan) => handleAddHiit(hiitExercise, plan)}
        />
      )}

      {removingItem && (
        <ConfirmDialog
          title="Remover do treino"
          message={`${removingItem.name} sai deste treino junto com os blocos configurados. O histórico das sessões continua.`}
          confirmLabel="Remover"
          danger
          onCancel={() => setRemovingItem(null)}
          onConfirm={async () => {
            await deleteWorkoutItem(removingItem.id)
            setRemovingItem(null)
          }}
        />
      )}

      {renaming && (
        <WorkoutFormModal
          workout={workout}
          onClose={() => setRenaming(false)}
          onSave={async (draft) => {
            await updateWorkout(workout.id, draft)
            setRenaming(false)
          }}
        />
      )}

      {confirmDelete && (
        <ConfirmDialog
          title="Excluir treino"
          message={`"${workout.name}" e sua lista de exercícios serão apagados. O histórico das sessões continua no app.`}
          confirmLabel="Excluir"
          danger
          onCancel={() => setConfirmDelete(false)}
          onConfirm={async () => {
            await deleteWorkout(workout.id)
            navigate('/')
          }}
        />
      )}
    </>
  )
}
