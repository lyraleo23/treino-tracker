import Dexie from 'dexie'
import {
  clampSessionsToIncrease,
  db,
  type ArenaSettings,
  DEFAULT_HYDRATION,
  DEFAULT_LADDER_RATIOS,
  DEFAULT_NUTRITION,
  type CardioField,
  type Cycle,
  type Exercise,
  type ExerciseKind,
  type ExerciseVariant,
  type Flag,
  type LadderRatios,
  type MealLogItem,
  type NextLoad,
  type NutritionSettings,
  type Program,
  type ProgressionSettings,
  type Session,
  type SessionSwap,
  type SetBlock,
  type SetLog,
  type Workout,
  type WorkoutItem,
} from './db'
import type { ProvaId } from './characters'
import { newId } from '../lib/id'
import { normalizeSearchText, startOfDay } from '../lib/format'
import { defaultVariantId, resolveVariantId, variantsOf } from '../lib/variants'
import { computeItemNutrition } from '../lib/nutrition'

// --- Exercícios ---------------------------------------------------------

export async function createExercise(data: {
  name: string
  kind: ExerciseKind
  muscleGroup?: string
  notes?: string
  videoUrl?: string
  photo?: Blob
  cardioFields?: CardioField[]
  weightStep?: number
  prova?: ProvaId
  variants?: ExerciseVariant[]
  defaultVariantId?: string
}): Promise<string> {
  const exercise: Exercise = {
    id: newId(),
    name: data.name.trim(),
    kind: data.kind,
    muscleGroup: data.muscleGroup?.trim() || undefined,
    notes: data.notes?.trim() || undefined,
    videoUrl: data.videoUrl?.trim() || undefined,
    cardioFields: data.cardioFields,
    weightStep: data.weightStep,
    prova: data.prova,
    variants: data.variants?.length ? data.variants : undefined,
    defaultVariantId: data.variants?.length ? data.defaultVariantId : undefined,
    photo: data.photo,
    photoUpdatedAt: data.photo ? Date.now() : undefined,
    archived: 0,
    createdAt: Date.now(),
  }
  await db.exercises.add(exercise)
  return exercise.id
}

export async function updateExercise(
  id: string,
  data: Partial<
    Pick<
      Exercise,
      | 'name'
      | 'kind'
      | 'muscleGroup'
      | 'notes'
      | 'archived'
      | 'photo'
      | 'videoUrl'
      | 'cardioFields'
      | 'weightStep'
      | 'prova'
      | 'variants'
      | 'defaultVariantId'
    >
  >,
): Promise<void> {
  await db.exercises.update(id, data)
}

/**
 * Grava os equivalentes do exercício **dos dois lados**: ligar o supino ao
 * supino na máquina faz o supino na máquina oferecer o supino também. Quem sai
 * da lista perde a volta junto.
 */
export async function setExerciseEquivalents(id: string, ids: string[]): Promise<void> {
  await db.transaction('rw', db.exercises, async () => {
    const wanted = new Set(ids.filter((other) => other !== id))
    // `undefined` no update apaga o campo: lista vazia não fica gravada.
    await db.exercises.update(id, { equivalents: wanted.size > 0 ? [...wanted] : undefined })

    for (const other of await db.exercises.toArray()) {
      if (other.id === id) continue
      const list = new Set(other.equivalents ?? [])
      const has = list.has(id)
      if (wanted.has(other.id) === has) continue

      if (has) list.delete(id)
      else list.add(id)
      await db.exercises.update(other.id, {
        equivalents: list.size > 0 ? [...list] : undefined,
      })
    }
  })
}

/** Passar `undefined` remove a foto. */
export async function setExercisePhoto(id: string, photo: Blob | undefined): Promise<void> {
  await db.exercises.update(id, {
    photo,
    photoUpdatedAt: photo ? Date.now() : undefined,
  })
}

/** Foto de um personagem da Arena. Passar `undefined` volta para as iniciais. */
export async function setCharacterPhoto(
  characterId: string,
  photo: Blob | undefined,
): Promise<void> {
  if (photo) await db.characterPhotos.put({ characterId, photo, updatedAt: Date.now() })
  else await db.characterPhotos.delete(characterId)
}

/** Tira o exercício do catálogo sem tocar no que já foi levantado com ele. */
export async function setExerciseArchived(id: string, archived: Flag): Promise<void> {
  await db.exercises.update(id, { archived })
}

/**
 * Junta dois exercícios que deveriam ser um só: todo o histórico e as vagas em
 * treinos passam para o destino, e a origem sai do catálogo.
 *
 * O `exerciseId` é reescrito, e com ele a forma: as formas da origem entram no
 * destino — casadas pelo nome quando ele já tem uma igual —, para a barra da
 * origem continuar sendo barra. Os logs guardam também `workoutItemId` e
 * `blockId`, que continuam apontando para itens e blocos intactos. Os
 * equivalentes e as trocas de sessão que citavam a origem passam a citar o
 * destino.
 */
export async function mergeExercises(sourceId: string, targetId: string): Promise<void> {
  if (sourceId === targetId) return

  await db.transaction(
    'rw',
    [db.exercises, db.workoutItems, db.setLogs, db.sessions],
    async () => {
      const target = await db.exercises.get(targetId)
      if (!target) return
      const source = await db.exercises.get(sourceId)

      // Forma da origem → forma do destino.
      const variants = [...variantsOf(target)]
      const variantMap = new Map<string, string>()
      for (const variant of variantsOf(source)) {
        const same = variants.find(
          (v) => normalizeSearchText(v.name) === normalizeSearchText(variant.name),
        )
        if (same) {
          variantMap.set(variant.id, same.id)
          continue
        }
        const id = variants.some((v) => v.id === variant.id) ? newId() : variant.id
        variants.push({ id, name: variant.name })
        variantMap.set(variant.id, id)
      }

      const sourceHasVariants = variantsOf(source).length > 0
      const sourceDefault = defaultVariantId(source)
      // Sem formas na origem, tudo dela era uma coisa só e cai na padrão do
      // destino. Uma forma já removida da origem continua órfã: herdar carga
      // dela seria pior que não herdar.
      const mapLogVariant = (variantId: string | undefined) => {
        if (!sourceHasVariants) return undefined
        const own = variantId ?? sourceDefault
        return own ? (variantMap.get(own) ?? own) : undefined
      }

      const equivalents = new Set([
        ...(target.equivalents ?? []),
        ...(source?.equivalents ?? []),
      ])
      equivalents.delete(sourceId)
      equivalents.delete(targetId)

      await db.exercises.update(targetId, {
        variants: variants.length > 0 ? variants : undefined,
        defaultVariantId:
          variantsOf(target).length > 0
            ? target.defaultVariantId
            : sourceDefault && variantMap.get(sourceDefault),
        equivalents: equivalents.size > 0 ? [...equivalents] : undefined,
      })

      await db.setLogs
        .where('exerciseId')
        .equals(sourceId)
        .modify((log: SetLog) => {
          log.exerciseId = targetId
          const variantId = mapLogVariant(log.variantId)
          if (variantId) log.variantId = variantId
          else delete log.variantId
        })

      await db.workoutItems
        .where('exerciseId')
        .equals(sourceId)
        .modify((item: WorkoutItem) => {
          item.exerciseId = targetId
          const own = resolveVariantId(source, item.variantId)
          const variantId = own ? variantMap.get(own) : undefined
          if (variantId) item.variantId = variantId
          else delete item.variantId
        })

      // Quem apontava a origem como equivalente passa a apontar o destino.
      for (const other of await db.exercises.toArray()) {
        if (other.id === sourceId || other.id === targetId) continue
        if (!other.equivalents?.includes(sourceId)) continue
        const list = new Set(other.equivalents.filter((id) => id !== sourceId))
        list.add(targetId)
        await db.exercises.update(other.id, { equivalents: [...list] })
      }

      await db.sessions.toCollection().modify((session: Session) => {
        for (const swap of Object.values(session.swaps ?? {})) {
          if (swap.exerciseId !== sourceId) continue
          swap.exerciseId = targetId
          const own = resolveVariantId(source, swap.variantId)
          swap.variantId = own ? variantMap.get(own) : undefined
        }
      })

      await db.exercises.delete(sourceId)
    },
  )
}

/**
 * Remove de vez o exercício, seus itens de treino e os blocos deles.
 *
 * Só vale para exercício **sem histórico**: apagar um que tem séries destruiria
 * sessões passadas que não dá para recriar. Com histórico o caminho é arquivar
 * ou mesclar — e a guarda mora aqui, não só na tela.
 */
export async function deleteExercise(id: string): Promise<void> {
  await db.transaction(
    'rw',
    [db.exercises, db.workoutItems, db.setBlocks, db.setLogs],
    async () => {
      if ((await db.setLogs.where('exerciseId').equals(id).count()) > 0) return

      const items = await db.workoutItems.where('exerciseId').equals(id).toArray()
      // Os blocos são filhos do item: sem apagá-los aqui ficariam no banco sem
      // nenhum caminho que chegue de volta neles.
      for (const item of items) {
        await db.setBlocks.where('workoutItemId').equals(item.id).delete()
      }

      await db.workoutItems.where('exerciseId').equals(id).delete()
      await db.exercises.delete(id)

      // Ninguém continua oferecendo como troca um exercício que não existe.
      for (const other of await db.exercises.toArray()) {
        if (!other.equivalents?.includes(id)) continue
        const list = other.equivalents.filter((equivalent) => equivalent !== id)
        await db.exercises.update(other.id, {
          equivalents: list.length > 0 ? list : undefined,
        })
      }
    },
  )
}

// --- Configuração -------------------------------------------------------

/** Grava as proporções da escada; a linha é criada no primeiro salvamento. */
export async function saveLadderRatios(ladder: LadderRatios): Promise<void> {
  const current = await db.settings.get('app')
  await db.settings.put({ ...current, id: 'app', ladder })
}

/**
 * Grava quantas sessões seguidas no topo da faixa são exigidas antes de sugerir
 * aumento de carga. O `ladder` é preenchido junto porque a linha pode nascer
 * aqui, e `Settings.ladder` não é opcional.
 */
export async function saveProgressionSettings(
  progression: ProgressionSettings,
): Promise<void> {
  const current = await db.settings.get('app')
  await db.settings.put({
    ...current,
    id: 'app',
    ladder: current?.ladder ?? DEFAULT_LADDER_RATIOS,
    progression: {
      sessionsToIncrease: clampSessionsToIncrease(progression.sessionsToIncrease),
    },
  })
}

export async function saveArenaSettings(arena: ArenaSettings): Promise<void> {
  const current = await db.settings.get('app')
  await db.settings.put({
    ...current,
    id: 'app',
    ladder: current?.ladder ?? DEFAULT_LADDER_RATIOS,
    arena,
  })
}

export async function saveHydrationGoal(goalMl: number): Promise<void> {
  const current = await db.settings.get('app')
  await db.settings.put({
    ...current,
    id: 'app',
    ladder: current?.ladder ?? DEFAULT_LADDER_RATIOS,
    hydration: { goalMl: Math.max(1, Math.round(goalMl)) },
  })
}

// --- Hidratação ---------------------------------------------------------

/** O quanto do volume conta para a meta, com a bebida sumida valendo integral. */
function countedFor(ml: number, factor: number | undefined): number {
  return Math.round(ml * (factor ?? 1))
}

/**
 * Registra um consumo. Congela duas coisas: o `countedMl` pelo fator vigente e
 * a meta do dia no `HydrationDay`. Sem isso, recalibrar um fator ou subir a
 * meta reescreveria dias já julgados.
 */
export async function logDrink(data: { drinkId: string; ml: number; at?: number }): Promise<void> {
  const at = data.at ?? Date.now()
  const day = startOfDay(at)

  await db.transaction('rw', [db.drinks, db.drinkLogs, db.hydrationDays, db.settings], async () => {
    const drink = await db.drinks.get(data.drinkId)

    if (!(await db.hydrationDays.get(day))) {
      const settings = await db.settings.get('app')
      await db.hydrationDays.add({
        day,
        goalMl: settings?.hydration?.goalMl ?? DEFAULT_HYDRATION.goalMl,
      })
    }

    await db.drinkLogs.add({
      id: newId(),
      day,
      at,
      drinkId: data.drinkId,
      ml: data.ml,
      countedMl: countedFor(data.ml, drink?.factor),
    })
  })
}

/**
 * Corrige um lançamento. Aqui o `countedMl` é recalculado com o fator **atual**
 * — quem está editando quer justamente o valor de hoje, não o congelado.
 */
export async function updateDrinkLog(
  id: string,
  data: { drinkId: string; ml: number },
): Promise<void> {
  const drink = await db.drinks.get(data.drinkId)
  await db.drinkLogs.update(id, {
    drinkId: data.drinkId,
    ml: data.ml,
    countedMl: countedFor(data.ml, drink?.factor),
  })
}

export async function deleteDrinkLog(id: string): Promise<void> {
  await db.drinkLogs.delete(id)
}

export async function saveDrink(
  data: { id?: string; name: string; factor: number },
): Promise<void> {
  if (data.id) {
    await db.drinks.update(data.id, { name: data.name.trim(), factor: data.factor })
    return
  }

  const last = await db.drinks.orderBy('order').last()
  await db.drinks.add({
    id: newId(),
    name: data.name.trim(),
    factor: data.factor,
    order: (last?.order ?? -1) + 1,
    archived: 0,
    createdAt: Date.now(),
  })
}

export async function saveContainer(
  data: { id?: string; name: string; ml: number },
): Promise<void> {
  if (data.id) {
    await db.containers.update(data.id, { name: data.name.trim(), ml: data.ml })
    return
  }

  const last = await db.containers.orderBy('order').last()
  await db.containers.add({
    id: newId(),
    name: data.name.trim(),
    ml: data.ml,
    order: (last?.order ?? -1) + 1,
    archived: 0,
    createdAt: Date.now(),
  })
}

/** Apaga bebida ou recipiente do catálogo; os lançamentos ficam no histórico. */
export async function deleteDrink(id: string): Promise<void> {
  await db.transaction('rw', [db.drinks, db.drinkShortcuts], async () => {
    await db.drinkShortcuts.where('drinkId').equals(id).delete()
    await db.drinks.delete(id)
  })
}

export async function deleteContainer(id: string): Promise<void> {
  await db.transaction('rw', [db.containers, db.drinkShortcuts], async () => {
    await db.drinkShortcuts.where('containerId').equals(id).delete()
    await db.containers.delete(id)
  })
}

export async function addShortcut(drinkId: string, containerId: string): Promise<void> {
  const existing = await db.drinkShortcuts
    .filter((s) => s.drinkId === drinkId && s.containerId === containerId)
    .first()
  if (existing) return

  const last = await db.drinkShortcuts.orderBy('order').last()
  await db.drinkShortcuts.add({
    id: newId(),
    drinkId,
    containerId,
    order: (last?.order ?? -1) + 1,
  })
}

export async function deleteShortcut(id: string): Promise<void> {
  await db.drinkShortcuts.delete(id)
}

// --- Nutrição -------------------------------------------------------------

/** Objeto, e não cinco posicionais: `saveNutritionGoal(1900, 2050, 156, 207, 62)` não se lê. */
export async function saveNutritionGoal(goal: Required<NutritionSettings>): Promise<void> {
  const current = await db.settings.get('app')
  await db.settings.put({
    ...current,
    id: 'app',
    ladder: current?.ladder ?? DEFAULT_LADDER_RATIOS,
    nutrition: {
      kcalMin: Math.max(1, Math.round(goal.kcalMin)),
      kcalMax: Math.max(1, Math.round(goal.kcalMax)),
      proteinG: Math.max(1, Math.round(goal.proteinG)),
      carbsG: Math.max(1, Math.round(goal.carbsG)),
      fatG: Math.max(1, Math.round(goal.fatG)),
    },
  })
}

type LoggedItemInput = { foodId: string; quantity: number; unit: string }

/**
 * Registra uma refeição. Congela duas coisas: a nutrição de cada item pelo
 * catálogo vigente no momento e as metas do dia no `NutritionDay` — sem isso,
 * editar um alimento ou a meta depois reescreveria dias já julgados.
 */
export async function logMeal(data: {
  mealId: string
  items: LoggedItemInput[]
  at?: number
}): Promise<string> {
  const at = data.at ?? Date.now()
  const day = startOfDay(at)
  const kept = data.items.filter((item) => item.quantity > 0)

  return db.transaction(
    'rw',
    [db.foods, db.mealLogs, db.mealLogItems, db.nutritionDays, db.settings],
    async () => {
      if (!(await db.nutritionDays.get(day))) {
        const settings = await db.settings.get('app')
        const goal = settings?.nutrition ?? DEFAULT_NUTRITION
        await db.nutritionDays.add({
          day,
          kcalMin: goal.kcalMin,
          kcalMax: goal.kcalMax,
          proteinG: goal.proteinG ?? DEFAULT_NUTRITION.proteinG,
          carbsG: goal.carbsG ?? DEFAULT_NUTRITION.carbsG,
          fatG: goal.fatG ?? DEFAULT_NUTRITION.fatG,
        })
      }

      const mealLogId = newId()
      await db.mealLogs.add({ id: mealLogId, day, mealId: data.mealId, at })

      for (const entry of kept) {
        const food = await db.foods.get(entry.foodId)
        const computed = computeItemNutrition(food, entry.quantity, entry.unit)
        const item: MealLogItem = {
          id: newId(),
          mealLogId,
          day,
          foodId: entry.foodId,
          quantity: entry.quantity,
          unit: entry.unit,
          calories: computed.calories,
          proteinG: computed.proteinG,
          carbsG: computed.carbsG,
          fatG: computed.fatG,
          nutritionKnown: computed.known,
        }
        await db.mealLogItems.add(item)
      }

      return mealLogId
    },
  )
}

/**
 * Corrige um registro já salvo. Aqui a nutrição é recalculada com o catálogo
 * **atual** — quem está editando quer o valor de hoje, não o congelado.
 */
export async function updateMealLog(id: string, items: LoggedItemInput[]): Promise<void> {
  const mealLog = await db.mealLogs.get(id)
  if (!mealLog) return

  const kept = items.filter((item) => item.quantity > 0)

  await db.transaction('rw', [db.foods, db.mealLogItems], async () => {
    await db.mealLogItems.where('mealLogId').equals(id).delete()

    for (const entry of kept) {
      const food = await db.foods.get(entry.foodId)
      const computed = computeItemNutrition(food, entry.quantity, entry.unit)
      await db.mealLogItems.add({
        id: newId(),
        mealLogId: id,
        day: mealLog.day,
        foodId: entry.foodId,
        quantity: entry.quantity,
        unit: entry.unit,
        calories: computed.calories,
        proteinG: computed.proteinG,
        carbsG: computed.carbsG,
        fatG: computed.fatG,
        nutritionKnown: computed.known,
      })
    }
  })
}

export async function deleteMealLog(id: string): Promise<void> {
  await db.transaction('rw', [db.mealLogs, db.mealLogItems], async () => {
    await db.mealLogItems.where('mealLogId').equals(id).delete()
    await db.mealLogs.delete(id)
  })
}

// --- Programas ----------------------------------------------------------

export async function createProgram(name: string, cycle?: Cycle): Promise<string> {
  const [last, total] = await Promise.all([
    db.programs.orderBy('order').last(),
    db.programs.count(),
  ])

  const program: Program = {
    id: newId(),
    name: name.trim(),
    order: (last?.order ?? -1) + 1,
    // Nasce guardado quando já existe um programa rodando: assim dá para montar
    // a próxima bateria com calma sem esvaziar a aba Treinos antes da hora.
    archived: total === 0 ? 0 : 1,
    createdAt: Date.now(),
    cycle,
    cycleStartedAt: cycle ? Date.now() : undefined,
  }
  await db.programs.add(program)
  return program.id
}

/** Ativa um programa e guarda os demais — só um fica ativo por vez. */
export async function activateProgram(id: string): Promise<void> {
  await db.transaction('rw', db.programs, async () => {
    await db.programs.toCollection().modify({ archived: 1 })
    await db.programs.update(id, { archived: 0 })
  })
}

export async function updateProgram(
  id: string,
  data: { name: string; cycle?: Cycle },
): Promise<void> {
  const current = await db.programs.get(id)
  if (!current) return

  // Começou um ciclo agora (ou trocou o método): a contagem recomeça.
  const cycleChanged = JSON.stringify(current.cycle) !== JSON.stringify(data.cycle)

  await db.programs.update(id, {
    name: data.name.trim(),
    cycle: data.cycle,
    cycleStartedAt: data.cycle
      ? cycleChanged
        ? Date.now()
        : (current.cycleStartedAt ?? Date.now())
      : undefined,
  })
}

/** Recomeça a contagem do ciclo mantendo o método escolhido. */
export async function renewProgramCycle(id: string): Promise<void> {
  const program = await db.programs.get(id)
  if (!program?.cycle) return

  const cycle: Cycle =
    program.cycle.kind === 'date'
      ? // Data já passou: estende pelo mesmo tamanho do ciclo anterior.
        {
          kind: 'date',
          until:
            Date.now() +
            Math.max(
              7 * 86400000,
              program.cycle.until - (program.cycleStartedAt ?? program.createdAt),
            ),
        }
      : program.cycle

  await db.programs.update(id, { cycle, cycleStartedAt: Date.now() })
}

/**
 * Apaga o programa e todo o plano dentro dele. As sessões já realizadas
 * continuam no histórico: elas guardam o nome do treino como snapshot.
 */
export async function deleteProgram(id: string): Promise<void> {
  await db.transaction(
    'rw',
    [db.programs, db.workouts, db.workoutItems, db.setBlocks],
    async () => {
      // Sem nenhum programa não haveria onde criar treino: o último nunca sai.
      if ((await db.programs.count()) <= 1) return

      const program = await db.programs.get(id)
      // O ativo não se apaga; é preciso ativar outro antes.
      if (!program || program.archived === 0) return

      const workouts = await db.workouts.where('programId').equals(id).toArray()
      for (const workout of workouts) {
        const items = await db.workoutItems.where('workoutId').equals(workout.id).toArray()
        for (const item of items) {
          await db.setBlocks.where('workoutItemId').equals(item.id).delete()
        }
        await db.workoutItems.where('workoutId').equals(workout.id).delete()
      }

      await db.workouts.where('programId').equals(id).delete()
      await db.programs.delete(id)
    },
  )
}

/**
 * Copia o plano de um treino para outro programa: treino, itens e blocos com
 * ids novos. Sessões e séries não vêm junto — são histórico, não plano. Ainda
 * assim a cópia abre com as cargas certas, porque a busca do último peso casa
 * os blocos por papel e não por id.
 */
export async function copyWorkoutToProgram(
  workoutId: string,
  targetProgramId: string,
): Promise<string | undefined> {
  return db.transaction(
    'rw',
    [db.workouts, db.workoutItems, db.setBlocks],
    async () => {
      const source = await db.workouts.get(workoutId)
      if (!source) return undefined

      const last = await db.workouts
        .where('[programId+order]')
        .between([targetProgramId, Dexie.minKey], [targetProgramId, Dexie.maxKey])
        .last()

      const copy: Workout = {
        id: newId(),
        programId: targetProgramId,
        name: source.name,
        order: (last?.order ?? -1) + 1,
        archived: 0,
        createdAt: Date.now(),
        outOfRotation: source.outOfRotation,
      }
      await db.workouts.add(copy)

      const items = await db.workoutItems
        .where('[workoutId+order]')
        .between([workoutId, Dexie.minKey], [workoutId, Dexie.maxKey])
        .toArray()

      for (const item of items) {
        const itemCopy: WorkoutItem = { ...item, id: newId(), workoutId: copy.id }
        await db.workoutItems.add(itemCopy)

        const blocks = await db.setBlocks
          .where('[workoutItemId+order]')
          .between([item.id, Dexie.minKey], [item.id, Dexie.maxKey])
          .toArray()

        await db.setBlocks.bulkAdd(
          blocks.map((block) => ({ ...block, id: newId(), workoutItemId: itemCopy.id })),
        )
      }

      return copy.id
    },
  )
}

/** Clona o programa inteiro — o atalho para montar a próxima bateria. */
export async function duplicateProgram(id: string, name: string): Promise<string> {
  const source = await db.programs.get(id)
  const targetId = await createProgram(name, source?.cycle)

  const workouts = await db.workouts
    .where('[programId+order]')
    .between([id, Dexie.minKey], [id, Dexie.maxKey])
    .toArray()

  for (const workout of workouts) {
    await copyWorkoutToProgram(workout.id, targetId)
  }

  return targetId
}

// --- Treinos ------------------------------------------------------------

interface WorkoutDraft {
  name: string
  inRotation: boolean
}

export async function createWorkout(programId: string, data: WorkoutDraft): Promise<string> {
  const last = await db.workouts
    .where('[programId+order]')
    .between([programId, Dexie.minKey], [programId, Dexie.maxKey])
    .last()

  const workout: Workout = {
    id: newId(),
    programId,
    name: data.name.trim(),
    order: (last?.order ?? -1) + 1,
    archived: 0,
    createdAt: Date.now(),
    outOfRotation: data.inRotation ? undefined : true,
  }
  await db.workouts.add(workout)
  return workout.id
}

export async function updateWorkout(id: string, data: WorkoutDraft): Promise<void> {
  await db.workouts.update(id, {
    name: data.name.trim(),
    // `undefined` no update apaga o campo: voltar para a rotação não deixa
    // `false` gravado.
    outOfRotation: data.inRotation ? undefined : true,
  })
}

/** Apaga o treino e seus itens; as sessões já realizadas continuam no histórico. */
export async function deleteWorkout(id: string): Promise<void> {
  await db.transaction('rw', [db.workouts, db.workoutItems, db.setBlocks], async () => {
    const items = await db.workoutItems.where('workoutId').equals(id).toArray()
    // Os blocos são filhos do item: sem apagá-los aqui ficariam no banco para
    // sempre, sem nenhum caminho que chegue de volta neles.
    for (const item of items) {
      await db.setBlocks.where('workoutItemId').equals(item.id).delete()
    }

    await db.workoutItems.where('workoutId').equals(id).delete()
    await db.workouts.delete(id)
  })
}

/** Troca a posição de dois treinos adjacentes dentro do programa. */
export async function moveWorkout(id: string, direction: -1 | 1): Promise<void> {
  await db.transaction('rw', db.workouts, async () => {
    const workout = await db.workouts.get(id)
    if (!workout) return

    // A ordem é interna ao programa: comparar com treinos de outra bateria
    // trocaria posições que não estão na tela.
    const all = await db.workouts
      .where('[programId+order]')
      .between([workout.programId, Dexie.minKey], [workout.programId, Dexie.maxKey])
      .toArray()

    const index = all.findIndex((w) => w.id === id)
    const target = index + direction
    if (index < 0 || target < 0 || target >= all.length) return

    const current = all[index]!
    const other = all[target]!
    await db.workouts.update(current.id, { order: other.order })
    await db.workouts.update(other.id, { order: current.order })
  })
}

// --- Itens do treino ----------------------------------------------------

export async function addWorkoutItem(data: {
  workoutId: string
  exerciseId: string
  variantId?: string
  preset?: BlockPreset
}): Promise<string> {
  const last = await db.workoutItems
    .where('[workoutId+order]')
    .between([data.workoutId, Dexie.minKey], [data.workoutId, Dexie.maxKey])
    .last()

  const item: WorkoutItem = {
    id: newId(),
    workoutId: data.workoutId,
    exerciseId: data.exerciseId,
    variantId: data.variantId,
    order: (last?.order ?? -1) + 1,
  }
  await db.workoutItems.add(item)

  if (data.preset) await applyPreset(item.id, data.preset)
  return item.id
}

/**
 * Com que forma este treino faz o exercício. Trocar não mexe em série alguma:
 * o histórico de cada forma continua dela, e a próxima sessão já pré-preenche
 * com o da forma escolhida.
 */
export async function setWorkoutItemVariant(
  id: string,
  variantId: string | undefined,
): Promise<void> {
  // `undefined` no update apaga o campo, e a forma padrão volta a valer.
  await db.workoutItems.update(id, { variantId })
}

/** Remove o exercício do treino junto com os blocos que só existiam nele. */
export async function deleteWorkoutItem(id: string): Promise<void> {
  await db.transaction('rw', db.workoutItems, db.setBlocks, async () => {
    await db.setBlocks.where('workoutItemId').equals(id).delete()
    await db.workoutItems.delete(id)
  })
}

export async function moveWorkoutItem(id: string, direction: -1 | 1): Promise<void> {
  await db.transaction('rw', db.workoutItems, async () => {
    const item = await db.workoutItems.get(id)
    if (!item) return

    const siblings = await db.workoutItems
      .where('[workoutId+order]')
      .between([item.workoutId, Dexie.minKey], [item.workoutId, Dexie.maxKey])
      .toArray()

    const index = siblings.findIndex((i) => i.id === id)
    const target = index + direction
    if (target < 0 || target >= siblings.length) return

    const other = siblings[target]!
    await db.workoutItems.update(item.id, { order: other.order })
    await db.workoutItems.update(other.id, { order: item.order })
  })
}

// --- Blocos de séries ---------------------------------------------------

export type BlockPreset =
  | 'feederWorking'
  | 'clusterFull'
  | 'simple'
  | 'time'
  | 'cardio'
  | 'cardioLadder'

export type BlockDraft = Omit<SetBlock, 'id' | 'workoutItemId' | 'order'>

/** Bloco de aquecimento sugerido ao adicionar um do tipo warmup. */
export const WARMUP_DEFAULT: BlockDraft = {
  kind: 'warmup',
  sets: 2,
  target: { kind: 'repsRange', min: 15, max: 20 },
  note: 'carga moderada',
}

/**
 * Working set fatiado: 3 blocos de 3 a 4 reps com 20s entre eles. O `restSeconds`
 * é esse respiro curto; o descanso longo que vem depois do cluster não tem campo
 * próprio no bloco, então fica na observação, que a tela mostra logo abaixo.
 */
export const CLUSTER_DEFAULT: BlockDraft = {
  kind: 'cluster',
  sets: 3,
  target: { kind: 'repsRange', min: 3, max: 4 },
  restSeconds: 20,
  note: '20s entre blocos · 2 a 3 min ao terminar',
}

/** Back-off: uma série leve de 10 a 12 reps fechando o exercício. */
export const BACKOFF_DEFAULT: BlockDraft = {
  kind: 'backoff',
  sets: 1,
  target: { kind: 'repsRange', min: 10, max: 12 },
  restSeconds: 60,
  restSecondsMax: 120,
}

/**
 * Modelos prontos para não montar quatro blocos na mão a cada exercício.
 * `feederWorking` reproduz a estrutura do plano Upper Body; `clusterFull` é o
 * exercício inteiro da planilha, do aquecimento ao back-off.
 */
const PRESETS: Record<BlockPreset, BlockDraft[]> = {
  feederWorking: [
    { kind: 'feeder', sets: 2, target: { kind: 'repsRange', min: 5, max: 6 }, restSeconds: 60 },
    { kind: 'feeder', sets: 2, target: { kind: 'repsRange', min: 5, max: 6 }, restSeconds: 120 },
    {
      kind: 'working',
      sets: 2,
      target: { kind: 'repsRange', min: 8, max: 10 },
      restSeconds: 120,
      restSecondsMax: 180,
    },
    {
      kind: 'working',
      sets: 2,
      target: { kind: 'repsRange', min: 8, max: 10 },
      restSeconds: 120,
      restSecondsMax: 180,
    },
  ],
  clusterFull: [
    WARMUP_DEFAULT,
    { kind: 'feeder', sets: 2, target: { kind: 'repsRange', min: 5, max: 6 }, restSeconds: 60 },
    {
      kind: 'feeder',
      sets: 2,
      target: { kind: 'repsRange', min: 5, max: 6 },
      restSeconds: 60,
      restSecondsMax: 120,
    },
    CLUSTER_DEFAULT,
    BACKOFF_DEFAULT,
  ],
  simple: [
    {
      kind: 'working',
      sets: 3,
      target: { kind: 'repsRange', min: 8, max: 12 },
      restSeconds: 120,
    },
  ],
  time: [{ kind: 'working', sets: 3, target: { kind: 'time', seconds: 60 }, restSeconds: 60 }],
  cardio: [{ kind: 'interval', sets: 1, target: { kind: 'cardio', seconds: 20 * 60 } }],
  // Quatro trechos de 4 min, prontos para receber inclinação e velocidade.
  cardioLadder: Array.from({ length: 4 }, () => ({
    kind: 'interval' as const,
    sets: 1,
    target: { kind: 'cardio' as const, seconds: 4 * 60 },
  })),
}

async function nextBlockOrder(workoutItemId: string): Promise<number> {
  const last = await db.setBlocks
    .where('[workoutItemId+order]')
    .between([workoutItemId, Dexie.minKey], [workoutItemId, Dexie.maxKey])
    .last()
  return (last?.order ?? -1) + 1
}

export async function addSetBlock(
  workoutItemId: string,
  draft: BlockDraft,
): Promise<string> {
  const block: SetBlock = {
    ...draft,
    id: newId(),
    workoutItemId,
    order: await nextBlockOrder(workoutItemId),
  }
  await db.setBlocks.add(block)
  return block.id
}

export async function applyPreset(
  workoutItemId: string,
  preset: BlockPreset,
): Promise<void> {
  await addSetBlocks(workoutItemId, PRESETS[preset])
}

/** Acrescenta os blocos no fim do exercício, na ordem dada — o HIIT, por exemplo. */
export async function addSetBlocks(
  workoutItemId: string,
  drafts: BlockDraft[],
): Promise<void> {
  const start = await nextBlockOrder(workoutItemId)
  const blocks: SetBlock[] = drafts.map((draft, index) => ({
    ...draft,
    id: newId(),
    workoutItemId,
    order: start + index,
  }))
  await db.setBlocks.bulkAdd(blocks)
}

export async function updateSetBlock(
  id: string,
  data: Partial<BlockDraft>,
): Promise<void> {
  await db.setBlocks.update(id, data)
}

export async function deleteSetBlock(id: string): Promise<void> {
  await db.setBlocks.delete(id)
}

/** Duplica o bloco logo após o original — atalho para "Working Set 2". */
export async function duplicateSetBlock(id: string): Promise<void> {
  await db.transaction('rw', db.setBlocks, async () => {
    const block = await db.setBlocks.get(id)
    if (!block) return

    const siblings = await db.setBlocks
      .where('[workoutItemId+order]')
      .between([block.workoutItemId, Dexie.minKey], [block.workoutItemId, Dexie.maxKey])
      .toArray()

    // Abre espaço depois do original para a cópia entrar em seguida.
    for (const sibling of siblings) {
      if (sibling.order > block.order) {
        await db.setBlocks.update(sibling.id, { order: sibling.order + 1 })
      }
    }

    const { id: _ignored, ...rest } = block
    await db.setBlocks.add({ ...rest, id: newId(), order: block.order + 1 })
  })
}

export async function moveSetBlock(id: string, direction: -1 | 1): Promise<void> {
  await db.transaction('rw', db.setBlocks, async () => {
    const block = await db.setBlocks.get(id)
    if (!block) return

    const siblings = await db.setBlocks
      .where('[workoutItemId+order]')
      .between([block.workoutItemId, Dexie.minKey], [block.workoutItemId, Dexie.maxKey])
      .toArray()

    const index = siblings.findIndex((b) => b.id === id)
    const target = index + direction
    if (target < 0 || target >= siblings.length) return

    const other = siblings[target]!
    await db.setBlocks.update(block.id, { order: other.order })
    await db.setBlocks.update(other.id, { order: block.order })
  })
}

// --- Sessões ------------------------------------------------------------

export async function startSession(workout: Workout): Promise<string> {
  const session: Session = {
    id: newId(),
    workoutId: workout.id,
    workoutName: workout.name,
    startedAt: Date.now(),
  }
  await db.sessions.add(session)
  return session.id
}

/**
 * Finaliza a sessão. Se nada foi registrado, descarta em vez de deixar uma
 * sessão vazia poluindo o histórico.
 */
export async function finishSession(sessionId: string): Promise<'finished' | 'discarded'> {
  const logs = await db.setLogs.where('sessionId').equals(sessionId).count()
  if (logs === 0) {
    await discardSession(sessionId)
    return 'discarded'
  }
  await db.sessions.update(sessionId, { finishedAt: Date.now() })
  return 'finished'
}

export async function discardSession(sessionId: string): Promise<void> {
  await db.transaction('rw', db.sessions, db.setLogs, async () => {
    await db.setLogs.where('sessionId').equals(sessionId).delete()
    await db.sessions.delete(sessionId)
  })
}

/**
 * Marca ou desmarca um exercício como pulado. Não toca em série alguma: o que
 * já foi registrado antes da desistência continua sendo o que aconteceu.
 */
export async function setItemSkipped(
  sessionId: string,
  workoutItemId: string,
  skipped: boolean,
): Promise<void> {
  await db.transaction('rw', db.sessions, async () => {
    const session = await db.sessions.get(sessionId)
    if (!session) return

    const atual = new Set(session.skipped ?? [])
    if (skipped) atual.add(workoutItemId)
    else atual.delete(workoutItemId)

    await db.sessions.update(sessionId, { skipped: [...atual] })
  })
}

/**
 * Troca o exercício só nesta sessão — outra forma de fazer ou um equivalente —,
 * ou desfaz a troca com `null`. As séries já registradas continuam como foram
 * feitas: cada uma guarda o exercício e a forma de quando foi concluída.
 */
export async function setItemSwap(
  sessionId: string,
  workoutItemId: string,
  swap: SessionSwap | null,
): Promise<void> {
  await db.transaction('rw', db.sessions, async () => {
    const session = await db.sessions.get(sessionId)
    if (!session) return

    const swaps = { ...session.swaps }
    if (swap) swaps[workoutItemId] = swap
    else delete swaps[workoutItemId]

    await db.sessions.update(sessionId, {
      swaps: Object.keys(swaps).length > 0 ? swaps : undefined,
    })
  })
}

type SessionNotes = Pick<
  Session,
  'notes' | 'feeling' | 'strongPoints' | 'improvePoints'
>

export async function updateSessionNotes(
  sessionId: string,
  data: SessionNotes,
): Promise<void> {
  const clean = (value?: string) => value?.trim() || undefined
  await db.sessions.update(sessionId, {
    notes: clean(data.notes),
    feeling: clean(data.feeling),
    strongPoints: clean(data.strongPoints),
    improvePoints: clean(data.improvePoints),
  })
}

// --- Séries registradas -------------------------------------------------

export async function saveSetLog(data: {
  id?: string
  sessionId: string
  exerciseId: string
  workoutItemId: string
  blockId: string
  setIndex: number
  weight?: number
  reps?: number
  seconds?: number
  distance?: number
  speed?: number
  incline?: number
  resistance?: number
  heartRate?: number
  calories?: number
  note?: string
  nextLoad?: NextLoad
  /** Só na criação: a forma e a troca são de quando a série foi concluída. */
  variantId?: string
  swapped?: boolean
}): Promise<string> {
  const measures = {
    weight: data.weight,
    reps: data.reps,
    seconds: data.seconds,
    distance: data.distance,
    speed: data.speed,
    incline: data.incline,
    resistance: data.resistance,
    heartRate: data.heartRate,
    calories: data.calories,
    note: data.note?.trim() || undefined,
    // `undefined` no update apaga o campo: desmarcar não deixa `false` gravado,
    // e trocar de direção apaga a marca anterior.
    increaseNext: data.nextLoad === 'subir' ? (true as const) : undefined,
    decreaseNext: data.nextLoad === 'diminuir' ? (true as const) : undefined,
  }

  if (data.id) {
    await db.setLogs.update(data.id, measures)
    return data.id
  }

  const log: SetLog = {
    id: newId(),
    sessionId: data.sessionId,
    exerciseId: data.exerciseId,
    variantId: data.variantId,
    swapped: data.swapped ? true : undefined,
    workoutItemId: data.workoutItemId,
    blockId: data.blockId,
    setIndex: data.setIndex,
    ...measures,
    completedAt: Date.now(),
  }
  await db.setLogs.add(log)
  return log.id
}

export async function deleteSetLog(id: string): Promise<void> {
  await db.setLogs.delete(id)
}
