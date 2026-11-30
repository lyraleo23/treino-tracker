import { useState } from 'react'
import { Modal } from './Modal'
import { HIIT_LEVELS, hiitTotalSeconds, type HiitPlan } from '../lib/hiit'
import { parseNumber } from '../lib/format'

interface Props {
  /** Nome do exercício, para o título não deixar dúvida de onde os blocos vão. */
  exerciseName: string
  onSave: (plan: HiitPlan) => void | Promise<void>
  onClose: () => void
}

type Field = keyof HiitPlan

const FIELDS: { field: Field; label: string }[] = [
  { field: 'rounds', label: 'Tiros' },
  { field: 'workSeconds', label: 'Tiro (s)' },
  { field: 'restSeconds', label: 'Descanso (s)' },
  { field: 'warmupMinutes', label: 'Aquecimento (min)' },
  { field: 'cooldownMinutes', label: 'Desaquecimento (min)' },
]

function toText(plan: HiitPlan): Record<Field, string> {
  return {
    rounds: String(plan.rounds),
    workSeconds: String(plan.workSeconds),
    restSeconds: String(plan.restSeconds),
    warmupMinutes: String(plan.warmupMinutes).replace('.', ','),
    cooldownMinutes: String(plan.cooldownMinutes).replace('.', ','),
  }
}

/** "23 min" · "22 min 30s" */
function formatTotal(seconds: number): string {
  const rounded = Math.round(seconds)
  const minutes = Math.floor(rounded / 60)
  const rest = rounded % 60
  if (minutes === 0) return `${rest}s`
  return rest === 0 ? `${minutes} min` : `${minutes} min ${rest}s`
}

/**
 * Monta o HIIT de uma vez: escolhe o nível e, se quiser, ajusta os números.
 * Os níveis são os da planilha — 10 × 30/60, 12 × 30/30, 25 × 30/15 — com 5 min
 * de aquecimento e 3 de desaquecimento.
 */
export function HiitBuilderModal({ exerciseName, onSave, onClose }: Props) {
  const [values, setValues] = useState<Record<Field, string>>(() =>
    toText(HIIT_LEVELS[0]!.plan),
  )
  const [saving, setSaving] = useState(false)

  const plan: HiitPlan = {
    rounds: Math.round(parseNumber(values.rounds) ?? 0),
    workSeconds: Math.round(parseNumber(values.workSeconds) ?? 0),
    restSeconds: Math.round(parseNumber(values.restSeconds) ?? 0),
    warmupMinutes: Math.max(0, parseNumber(values.warmupMinutes) ?? 0),
    cooldownMinutes: Math.max(0, parseNumber(values.cooldownMinutes) ?? 0),
  }
  const valid = plan.rounds >= 1 && plan.workSeconds >= 1 && plan.restSeconds >= 0

  const activeLevel = HIIT_LEVELS.find((level) =>
    (Object.keys(level.plan) as Field[]).every((field) => level.plan[field] === plan[field]),
  )

  return (
    <Modal
      title={`HIIT · ${exerciseName}`}
      onClose={onClose}
      actions={
        <>
          <button type="button" className="btn btn--ghost" onClick={onClose}>
            Cancelar
          </button>
          <button
            type="button"
            className="btn btn--primary"
            disabled={!valid || saving}
            onClick={async () => {
              setSaving(true)
              try {
                await onSave(plan)
              } finally {
                setSaving(false)
              }
            }}
          >
            Criar HIIT
          </button>
        </>
      }
    >
      <div className="stack">
        <div className="field">
          <span className="field__label">Nível</span>
          <div className="chip-grid">
            {HIIT_LEVELS.map((level) => (
              <button
                key={level.id}
                type="button"
                className={level === activeLevel ? 'chip-option is-active' : 'chip-option'}
                aria-pressed={level === activeLevel}
                onClick={() => setValues(toText(level.plan))}
              >
                {level.name}
                <span className="chip-option__sub">
                  {level.plan.rounds} × {level.plan.workSeconds}/{level.plan.restSeconds}s
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="hiit-grid">
          {FIELDS.map(({ field, label }) => (
            <label key={field} className="cardio-field">
              <span className="cardio-field__label">{label}</span>
              <input
                className="input input--center"
                inputMode={field.endsWith('Minutes') ? 'decimal' : 'numeric'}
                value={values[field]}
                onChange={(event) =>
                  setValues((current) => ({ ...current, [field]: event.target.value }))
                }
              />
            </label>
          ))}
        </div>

        {valid ? (
          <p className="hint" style={{ margin: 0 }}>
            <strong>{formatTotal(hiitTotalSeconds(plan))}</strong> no total
            {plan.warmupMinutes > 0 && ` · aquecimento de ${formatTotal(plan.warmupMinutes * 60)}`}
            {` · ${plan.rounds} tiros de ${plan.workSeconds}s`}
            {plan.restSeconds > 0
              ? ` com ${plan.restSeconds}s de descanso`
              : ' sem descanso'}
            {plan.cooldownMinutes > 0 &&
              ` · desaquecimento de ${formatTotal(plan.cooldownMinutes * 60)}`}
            .
          </p>
        ) : (
          <p className="hint" style={{ margin: 0 }}>
            Preencha ao menos 1 tiro com tempo maior que zero.
          </p>
        )}
        <p className="hint" style={{ margin: 0 }}>
          Na hora do treino, o cronômetro de tiros alterna tiro e descanso sozinho,
          com bipe na troca. Velocidade e inclinação dá para ajustar depois em cada
          bloco.
        </p>
      </div>
    </Modal>
  )
}
