import { useEffect, useRef, useState } from 'react'
import { useWakeLock } from '../hooks/useWakeLock'
import { beep, primeAudio, vibrate } from '../lib/feedback'
import { formatClock } from '../lib/format'
import { hiitPhaseAt, HIIT_PREP_SECONDS, type HiitPhase } from '../lib/hiit'
import { PauseIcon, PlayIcon } from './icons'

/**
 * Uma execução dos tiros. Mora na tela da sessão, e não aqui dentro: se o
 * exercício for recolhido no meio, o relógio continua e, ao reabrir, os tiros
 * que passaram são registrados de uma vez.
 */
export interface HiitRun {
  /** Séries (setIndex) que esta execução cobre, na ordem. */
  pending: number[]
  /** Quando o trecho atual de corrida começou; `null` em pausa. */
  anchor: number | null
  /** Tempo acumulado antes do `anchor`, em ms. */
  elapsedMs: number
  /** Quantos tiros desta execução já foram registrados. */
  logged: number
}

interface Props {
  work: number
  rest: number
  /** Total de séries do bloco, para "Tiro 3 de 10". */
  total: number
  /** Séries ainda não registradas, na ordem. */
  pending: number[]
  run: HiitRun | undefined
  onRunChange: (run: HiitRun | undefined) => void
  onRoundDone: (setIndex: number) => void
}

function elapsedOf(run: HiitRun, now: number): number {
  return (run.elapsedMs + (run.anchor === null ? 0 : now - run.anchor)) / 1000
}

function phaseKey(phase: HiitPhase): string {
  return phase.kind === 'work' || phase.kind === 'rest'
    ? `${phase.kind}-${phase.index}`
    : phase.kind
}

/** Cronômetro de tiros: conta tiro e descanso sozinho e registra cada tiro feito. */
export function HiitRunner({
  work,
  rest,
  total,
  pending,
  run,
  onRunChange,
  onRoundDone,
}: Props) {
  const [now, setNow] = useState(() => Date.now())
  const running = !!run && run.anchor !== null
  const lastKey = useRef<string | null>(null)
  const lastTick = useRef<number | null>(null)
  /** Guarda contra registrar o mesmo tiro duas vezes antes do estado voltar. */
  const loggedRef = useRef(run?.logged ?? 0)

  useWakeLock(running)

  useEffect(() => {
    if (!running) return
    const tick = () => setNow(Date.now())
    tick()
    const id = window.setInterval(tick, 200)
    return () => window.clearInterval(id)
  }, [running])

  const phase = run ? hiitPhaseAt(elapsedOf(run, now), run.pending.length, work, rest) : undefined

  useEffect(() => {
    if (!run || !phase) {
      lastKey.current = null
      lastTick.current = null
      return
    }
    loggedRef.current = Math.max(loggedRef.current, run.logged)

    // Tiros que terminaram desde a última olhada — mais de um quando a tela
    // ficou apagada ou o exercício recolhido.
    if (phase.completed > loggedRef.current) {
      for (let i = loggedRef.current; i < phase.completed; i += 1) {
        const setIndex = run.pending[i]
        if (setIndex !== undefined) onRoundDone(setIndex)
      }
      loggedRef.current = phase.completed
    }

    const key = phaseKey(phase)
    const first = lastKey.current === null
    if (!first && key !== lastKey.current) {
      if (phase.kind === 'done') {
        beep(3)
        vibrate([200, 100, 200, 100, 200])
      } else {
        beep(2)
        vibrate()
      }
    }
    lastKey.current = key

    // 3, 2, 1 antes de cada tiro: dá tempo de subir a velocidade.
    if (running && (phase.kind === 'prep' || phase.kind === 'rest')) {
      const second = Math.ceil(phase.remaining)
      if (second <= 3 && second !== lastTick.current && !first) beep(1)
      lastTick.current = second
    }

    if (phase.kind === 'done') {
      onRunChange(undefined)
    } else if (phase.completed !== run.logged) {
      onRunChange({ ...run, logged: phase.completed })
    }
  })

  if (!run || !phase || phase.kind === 'done') {
    if (pending.length === 0) return null
    const resuming = pending.length < total

    return (
      <div className="hiit-start">
        <button
          type="button"
          className="btn btn--block btn--primary"
          onClick={() => {
            primeAudio()
            loggedRef.current = 0
            onRunChange({ pending, anchor: Date.now(), elapsedMs: 0, logged: 0 })
          }}
        >
          <PlayIcon width={18} height={18} />
          {resuming
            ? `Continuar tiros · faltam ${pending.length}`
            : `Iniciar tiros · ${total} × ${work}s / ${rest}s`}
        </button>
        <span className="hint">
          Alterna tiro e descanso sozinho, com bipe na troca e contagem de 3 antes de
          cada tiro. Cada tiro concluído já fica registrado.
        </span>
      </div>
    )
  }

  const position =
    phase.kind === 'prep' ? run.pending[0] : run.pending[phase.index]
  const title =
    phase.kind === 'prep'
      ? 'Prepare-se'
      : phase.kind === 'work'
        ? `Tiro ${(position ?? 0) + 1} de ${total}`
        : 'Descanso'
  const next =
    phase.kind === 'rest'
      ? `Próximo: tiro ${(run.pending[phase.index + 1] ?? 0) + 1} de ${total}`
      : phase.kind === 'prep'
        ? `Primeiro: tiro ${(position ?? 0) + 1} de ${total}`
        : undefined

  const totalSeconds =
    HIIT_PREP_SECONDS + run.pending.length * work + (run.pending.length - 1) * rest
  const left = Math.max(0, totalSeconds - elapsedOf(run, now))
  const progress = 1 - phase.remaining / phase.length

  return (
    <div className={`hiit is-${phase.kind}${running ? '' : ' is-paused'}`} role="timer">
      <div className="hiit__title">{running ? title : `${title} · pausado`}</div>
      <div className="hiit__clock" aria-live="off">
        {formatClock(phase.remaining)}
      </div>
      <div className="hiit__bar" aria-hidden="true">
        <span style={{ width: `${Math.min(100, Math.max(0, progress * 100))}%` }} />
      </div>
      <div className="hiit__meta">
        {next && <span>{next}</span>}
        <span>
          {phase.completed} de {run.pending.length} feitos · faltam {formatClock(left)}
        </span>
      </div>
      <div className="row" style={{ gap: 8 }}>
        <button
          type="button"
          className="btn btn--block"
          onClick={() => {
            const at = Date.now()
            if (running) {
              onRunChange({ ...run, anchor: null, elapsedMs: run.elapsedMs + (at - run.anchor!) })
            } else {
              primeAudio()
              onRunChange({ ...run, anchor: at })
            }
          }}
        >
          {running ? <PauseIcon width={18} height={18} /> : <PlayIcon width={18} height={18} />}
          {running ? 'Pausar' : 'Retomar'}
        </button>
        <button
          type="button"
          className="btn btn--block btn--ghost"
          onClick={() => onRunChange(undefined)}
        >
          Encerrar
        </button>
      </div>
    </div>
  )
}
