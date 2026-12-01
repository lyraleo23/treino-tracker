import Dexie from 'dexie'
import { db, type Exercise, type SetLog } from './db'
import { CHARACTERS, getProva, PROVAS, RUNGS, type Prova, type ProvaId, type Rung } from './characters'
import {
  computeStanding,
  duelFor,
  loadOf,
  MARK_MODE,
  setStrength,
  strengthWindowStart,
  type Duel,
  type Standing,
} from '../lib/strength'
import { defaultVariantId, historyFilter } from '../lib/variants'

/**
 * As séries que disputam a prova do exercício: só as da forma padrão. A prova
 * descreve um movimento — o supino da Arena é o da barra —, e 20 kg em cada
 * halter não são a mesma marca que 20 kg na barra. Um equivalente com prova
 * própria disputa por ele mesmo.
 */
function arenaLogs(exercise: Exercise, logs: SetLog[]): SetLog[] {
  return logs.filter(historyFilter(exercise, defaultVariantId(exercise)))
}

/**
 * A sua marca num exercício: a série que conta (a maior da sessão mais
 * recente, ou a maior da janela — ver `MARK_MODE`).
 */
export interface Mark {
  value: number
  at: number
  exerciseId: string
  sessionId: string
}

interface Scored {
  log: SetLog
  value: number
}

function score(logs: SetLog[], prova: Prova): Scored[] {
  const scored: Scored[] = []
  for (const log of logs) {
    const value = setStrength(log, prova.unit)
    if (value !== undefined) scored.push({ log, value })
  }
  return scored
}

function toMark(item: Scored): Mark {
  return {
    value: item.value,
    at: item.log.completedAt,
    exerciseId: item.log.exerciseId,
    sessionId: item.log.sessionId,
  }
}

function best(scored: Scored[]): Mark | undefined {
  let top: Scored | undefined
  for (const item of scored) {
    if (!top || item.value > top.value) top = item
  }
  return top ? toMark(top) : undefined
}

/** A maior série de cada sessão, da sessão mais recente para a mais antiga. */
interface SessionTop {
  sessionId: string
  /** A última série da sessão: é o que diz qual sessão é a mais recente. */
  at: number
  top: Scored
}

function sessionTops(scored: Scored[]): SessionTop[] {
  const bySession = new Map<string, SessionTop>()
  for (const item of scored) {
    const current = bySession.get(item.log.sessionId)
    if (!current) {
      bySession.set(item.log.sessionId, {
        sessionId: item.log.sessionId,
        at: item.log.completedAt,
        top: item,
      })
      continue
    }
    current.at = Math.max(current.at, item.log.completedAt)
    if (item.value > current.top.value) current.top = item
  }
  return [...bySession.values()].sort((a, b) => b.at - a.at)
}

/**
 * A marca, conforme `MARK_MODE`. Com `latest`: a maior série da sessão mais
 * recente — mas sessão ainda aberta só pode subir a marca, então ela disputa
 * com as anteriores até a primeira já terminada.
 */
function markOf(scored: Scored[], open: ReadonlySet<string>): Mark | undefined {
  if (MARK_MODE === 'best') return best(scored)

  let mark: Mark | undefined
  for (const session of sessionTops(scored)) {
    if (!mark || session.top.value > mark.value) mark = toMark(session.top)
    if (!open.has(session.sessionId)) break
  }
  return mark
}

/** As sessões dessas séries que ainda não foram finalizadas. */
async function openSessions(logs: SetLog[]): Promise<Set<string>> {
  const ids = [...new Set(logs.map((log) => log.sessionId))]
  const sessions = await db.sessions.bulkGet(ids)
  return new Set(
    sessions
      .filter((session) => session !== undefined && session.finishedAt === undefined)
      .map((session) => session!.id),
  )
}

/**
 * Desde quando o degrau de carga `load` está vencido. Com `latest`, é o
 * começo da sequência atual de sessões que chegaram lá (sessão aberta abaixo
 * da carga não interrompe); com `best`, a primeira série da janela que chegou.
 */
function beatenSince(
  scored: Scored[],
  load: number,
  open: ReadonlySet<string>,
): number | undefined {
  if (MARK_MODE === 'best') {
    const chronological = [...scored].sort((a, b) => a.log.completedAt - b.log.completedAt)
    return chronological.find((item) => item.value >= load)?.log.completedAt
  }

  let since: number | undefined
  for (const session of sessionTops(scored)) {
    if (session.top.value >= load) since = session.top.log.completedAt
    else if (!open.has(session.sessionId)) break
  }
  return since
}

export interface ExerciseDuel {
  prova: Prova
  /** Sua marca, contando a sessão em andamento. */
  mark?: Mark
  duel: Duel
  /**
   * Alcançados nesta sessão: estavam na frente da melhor marca de antes dela e
   * agora não estão mais. Vazio fora de uma sessão.
   */
  newlyBeaten: Rung[]
  /** Desde quando cada degrau está vencido (pela `Rung.key`). */
  beatenAt: Record<string, number>
}

/**
 * A disputa de um exercício: o rival, os vencidos e — dentro de uma sessão —
 * quem caiu nela. `null` quando o exercício não está ligado a uma prova.
 */
export async function getExerciseDuel(
  exerciseId: string,
  sessionId?: string,
): Promise<ExerciseDuel | null> {
  const exercise = await db.exercises.get(exerciseId)
  const prova = getProva(exercise?.prova)
  if (!exercise || !prova) return null

  const logs = await db.setLogs
    .where('[exerciseId+completedAt]')
    .between([exerciseId, strengthWindowStart()], [exerciseId, Dexie.maxKey])
    .toArray()

  const scored = score(arenaLogs(exercise, logs), prova)
  const open = await openSessions(logs)
  const mark = markOf(scored, open)
  const before = markOf(
    scored.filter((item) => item.log.sessionId !== sessionId),
    open,
  )
  const duel = duelFor(prova.id, mark?.value, RUNGS)

  const newlyBeaten = sessionId
    ? duel.beaten.filter((r) => before === undefined || loadOf(r, prova.id)! > before.value)
    : []

  const beatenAt: Record<string, number> = {}
  for (const rung of duel.beaten) {
    const since = beatenSince(scored, loadOf(rung, prova.id)!, open)
    if (since !== undefined) beatenAt[rung.key] = since
  }

  return { prova, mark, duel, newlyBeaten, beatenAt }
}

/** Sua marca numa prova: a maior entre as marcas dos exercícios ligados a ela. */
export interface ProvaMark {
  prova: Prova
  /** Os exercícios ligados à prova, arquivados inclusive. */
  exercises: Exercise[]
  /** Ausente quando nenhum deles tem série na janela. */
  mark?: Mark
}

export interface Arena {
  /** Só as provas com pelo menos um exercício ligado, na ordem do catálogo. */
  marks: ProvaMark[]
  standing: Standing
}

/**
 * Tudo o que a aba Arena mostra. Duas máquinas na mesma prova disputam
 * separadas no treino; aqui, vale a melhor das duas.
 */
export async function getArena(): Promise<Arena> {
  const exercises = await db.exercises.toArray()
  const logs = await db.setLogs.where('completedAt').aboveOrEqual(strengthWindowStart()).toArray()

  const logsByExercise = new Map<string, SetLog[]>()
  for (const log of logs) {
    const list = logsByExercise.get(log.exerciseId)
    if (list) list.push(log)
    else logsByExercise.set(log.exerciseId, [log])
  }

  const open = await openSessions(logs)
  const marks: ProvaMark[] = []
  const values: Partial<Record<ProvaId, number>> = {}

  for (const prova of PROVAS) {
    const linked = exercises.filter((exercise) => exercise.prova === prova.id)
    if (linked.length === 0) continue

    // Cada exercício com a sua marca (a sessão mais recente DELE); entre duas
    // máquinas da mesma prova, vale a maior.
    let mark: Mark | undefined
    for (const exercise of linked) {
      const own = markOf(
        score(arenaLogs(exercise, logsByExercise.get(exercise.id) ?? []), prova),
        open,
      )
      if (own && (!mark || own.value > mark.value)) mark = own
    }
    if (mark) values[prova.id] = mark.value
    marks.push({ prova, exercises: linked, mark })
  }

  return { marks, standing: computeStanding(values, CHARACTERS) }
}
