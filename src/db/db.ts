import Dexie, { type Table } from 'dexie'
import { newId } from '../lib/id'
import { normalizeSearchText } from '../lib/format'
import { PROVA_BY_SEED_NAME, type ProvaId } from './characters'

/**
 * Repetições (peso × reps), tempo (duração) ou aeróbico (esteira, bicicleta,
 * corrida — com velocidade, inclinação e afins).
 */
export type ExerciseKind = 'reps' | 'time' | 'cardio'

/**
 * Métricas que um exercício aeróbico usa. São sete no total, mas nenhum
 * aparelho usa todas: a esteira não tem resistência, a bicicleta não tem
 * inclinação. Cada exercício declara as suas para a tela ficar enxuta.
 */
export type CardioField =
  | 'seconds'
  | 'distance'
  | 'speed'
  | 'incline'
  | 'resistance'
  | 'heartRate'
  | 'calories'

export const DEFAULT_CARDIO_FIELDS: CardioField[] = ['seconds', 'speed', 'incline']

/** Incremento de carga padrão, em kg. */
export const DEFAULT_WEIGHT_STEP = 2.5

/**
 * Proporções da escada de carga, todas relativas ao working set (100%). Os
 * feeders são interpolados entre `feederMin` e `feederMax`. O back-off é a
 * única que aponta para baixo depois da âncora: vale só na estreia do bloco,
 * porque dali em diante ele carrega a própria carga.
 */
export interface LadderRatios {
  warmup: number
  feederMin: number
  feederMax: number
  backoff: number
}

export const DEFAULT_LADDER_RATIOS: LadderRatios = {
  warmup: 0.5,
  feederMin: 0.7,
  feederMax: 0.85,
  backoff: 0.7,
}

/**
 * Regra de progressão de carga: quantas sessões **seguidas** fechando o topo da
 * faixa de repetições antes de sugerir subir o peso. Com 1, uma sessão cheia já
 * pede aumento na seguinte; com 2 ou mais, é preciso repetir o desempenho na
 * mesma carga antes de a sugestão aparecer.
 */
export interface ProgressionSettings {
  sessionsToIncrease: number
}

export const DEFAULT_PROGRESSION: ProgressionSettings = { sessionsToIncrease: 1 }

export interface ArenaSettings {
  /**
   * Mostra também as provas que nenhum personagem disputa (remada, prancha...)
   * na aba Arena, no seletor do exercício e na tela do exercício. Escondidas,
   * os exercícios continuam ligados a elas — só a tela deixa de listá-las.
   */
  showUndisputedProvas: boolean
}

export const DEFAULT_ARENA: ArenaSettings = { showUndisputedProvas: false }

/** Teto do seletor: cinco sessões seguidas já é conservador o bastante. */
export const MAX_SESSIONS_TO_INCREASE = 5

/** Mantém o valor dentro do seletor, mesmo vindo de um backup estranho. */
export function clampSessionsToIncrease(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_PROGRESSION.sessionsToIncrease
  return Math.min(MAX_SESSIONS_TO_INCREASE, Math.max(1, Math.round(value)))
}

export interface HydrationSettings {
  goalMl: number
}

/** Os 3 L/dia da prescrição (`Ingestão hídrica`, p. 11). */
export const DEFAULT_HYDRATION: HydrationSettings = { goalMl: 3000 }

/** O que a hidratação valia antes desta dieta; ver `migrarMetasDaDieta`. */
export const HYDRATION_DIETA_ANTERIOR: HydrationSettings = { goalMl: 2500 }

/**
 * As metas do dia, uma por macro. Cada uma é julgada do seu jeito, e é por isso
 * que não se misturam num veredito só:
 *
 * - caloria é **faixa** — ficar abaixo do piso e passar do teto são os dois
 *   desvios;
 * - proteína é **piso** — bater é o mínimo, passar é bom;
 * - carboidrato e gordura são **alvo** — o total que a dieta prescreve, de onde
 *   se pode ficar aquém ou além.
 *
 * Os três últimos são opcionais porque uma linha gravada antes de cada um deles
 * existir volta sem ele.
 */
export interface NutritionSettings {
  kcalMin: number
  kcalMax: number
  proteinG?: number
  carbsG?: number
  fatG?: number
}

/**
 * Os números do `Plano Alimentar — Leonardo Lyra` (08/10/2025 a 08/04/2026),
 * da tabela "Valor energético e distribuição de macronutrientes" (p. 3):
 * 1974 kcal, 156,2 g de proteína, 206,6 g de carboidrato, 61,6 g de lipídeo.
 *
 * A caloria vem da prescrição como um número só, e aqui precisa de faixa. Os
 * ±4% saem de onde a imprecisão está: a nutrição do catálogo é estimada, então
 * um dia bem seguido não cai no valor exato — uma faixa estreita demais faria
 * o app acusar desvio que é do cálculo, não do prato. Ajustável na tela.
 */
export const DEFAULT_NUTRITION: Required<NutritionSettings> = {
  kcalMin: 1900,
  kcalMax: 2050,
  proteinG: 156,
  carbsG: 207,
  fatG: 62,
}

/**
 * O que as metas valiam na dieta anterior. Só os três campos que existiam
 * então — carboidrato e gordura nasceram com esta dieta, e quem vem da antiga
 * nunca gravou valor neles. Ver `migrarMetasDaDieta`.
 */
export const NUTRITION_DIETA_ANTERIOR = {
  kcalMin: 2201,
  kcalMax: 2400,
  proteinG: 150,
}

/**
 * Linha única de configuração do app — `id` é sempre 'app'. Quando ela não
 * existe, quem lê cai nos padrões, então não há o que semear.
 */
export interface Settings {
  id: 'app'
  ladder: LadderRatios
  /** Ausente na linha gravada antes da regra de progressão existir. */
  progression?: ProgressionSettings
  /** Ausente na linha gravada antes da hidratação existir. */
  hydration?: HydrationSettings
  /** Ausente na linha gravada antes da nutrição existir. */
  nutrition?: NutritionSettings
  /** Ausente na linha gravada antes da opção da Arena existir. */
  arena?: ArenaSettings
}

/**
 * Passa as metas da dieta anterior para as da nova, **só se ninguém as tiver
 * mexido**. A dieta trocou, então continuar perseguindo 2200–2400 kcal seria
 * perseguir um alvo que não existe mais; por outro lado, sobrescrever um número
 * que a pessoa escolheu a dedo seria apagar uma decisão dela. Entre os dois, o
 * critério é simples: só migra o que ainda está exatamente no padrão antigo.
 *
 * Muda o objeto no lugar, para servir ao `.modify()` do Dexie.
 */
export function migrarMetasDaDieta(settings: Settings): void {
  const nutricao = settings.nutrition
  if (
    nutricao &&
    nutricao.kcalMin === NUTRITION_DIETA_ANTERIOR.kcalMin &&
    nutricao.kcalMax === NUTRITION_DIETA_ANTERIOR.kcalMax &&
    // Quem nunca abriu o modal depois da meta de proteína existir não tem o
    // campo; nos dois casos o valor é o padrão de então, não uma escolha.
    (nutricao.proteinG ?? NUTRITION_DIETA_ANTERIOR.proteinG) ===
      NUTRITION_DIETA_ANTERIOR.proteinG
  ) {
    settings.nutrition = { ...DEFAULT_NUTRITION }
  }

  if (settings.hydration?.goalMl === HYDRATION_DIETA_ANTERIOR.goalMl) {
    settings.hydration = { ...DEFAULT_HYDRATION }
  }
}

// --- Hidratação ---------------------------------------------------------

/** Uma bebida do catálogo: água, café, suco... */
export interface Drink {
  id: string
  name: string
  /**
   * Quanto do volume conta para a meta: 1 é integral, 0,8 conta 80%. Mora no
   * catálogo, e não no código, porque a evidência sobre o quanto cada bebida
   * hidrata é frouxa — quem usa calibra conforme acredita.
   */
  factor: number
  order: number
  archived: Flag
  createdAt: number
}

/** Um recipiente e o quanto ele leva. */
export interface Container {
  id: string
  name: string
  ml: number
  order: number
  archived: Flag
  createdAt: number
}

/** Combinação salva: um toque registra esta bebida neste recipiente. */
export interface DrinkShortcut {
  id: string
  drinkId: string
  containerId: string
  order: number
}

/** Um consumo registrado. */
export interface DrinkLog {
  id: string
  /** Meia-noite local do dia: agrupa sem varrer a tabela inteira. */
  day: number
  at: number
  drinkId: string
  /** O que foi bebido. */
  ml: number
  /** O que contou para a meta, congelado pelo fator vigente no registro. */
  countedMl: number
}

/**
 * O dia, com a meta que valia nele. Congelar a meta (e o `countedMl` de cada
 * registro) é o que impede o passado de ser reescrito: sem isso, subir a meta
 * ou recalibrar um fator faria dias antes batidos passarem a falhados.
 */
export interface HydrationDay {
  day: number
  goalMl: number
}

/** Flag booleana persistida como 0/1 porque o IndexedDB não indexa boolean. */
export type Flag = 0 | 1

// --- Nutrição ------------------------------------------------------------

/**
 * Um alimento do catálogo, com a nutrição por unidade-base. `baseUnit` é
 * texto livre ('un', 'g', 'ml', 'fatia', 'tbsp', 'tsp', 'portion',
 * 'un_serving') porque a dieta de origem usa unidades heterogêneas por
 * alimento — não faz sentido normalizar tudo para grama.
 */
export interface Food {
  id: string
  name: string
  baseUnit: string
  /** null quando a fonte não define nutrição (ex.: fruta variável do dia). */
  caloriesPerBaseUnit: number | null
  proteinPerBaseUnit: number | null
  carbsPerBaseUnit: number | null
  fatPerBaseUnit: number | null
  nutritionEstimated: boolean
  order: number
  archived: Flag
  createdAt: number
}

/** Um item dentro de uma opção do plano — a sugestão, não o que foi comido. */
export interface DietIngredient {
  foodId: string
  quantity: number
  unit: string
  /** Ingredientes que se substituem entre si dentro da mesma opção (ex.: kiwi OU papaia). */
  alternativeGroup?: string
  /** Quantidade não conversível de forma exata para o base_unit do alimento (ex.: "1 fio" de azeite). */
  estimated?: boolean
}

export type DietSelectionMode = 'one_from_each_category' | 'one_option'

/** Uma refeição fixa do dia: café da manhã, almoço... Dado de plano, não de execução. */
export interface DietMeal {
  id: string
  name: string
  order: number
  selectionMode: DietSelectionMode
  /** Chaves livres (ex.: {protein: 1, carbohydrate: 1} ou {options: 1}), batem com a categoria das DietOption da refeição. */
  selectionRules: Record<string, number>
  optionalSides?: string[]
  /**
   * O "Incluir no prato" da prescrição: entra qualquer que seja a opção
   * escolhida. Mora na refeição, e não na opção, porque repeti-lo nas dez
   * proteínas do almoço seria dez cópias da mesma linha — e mudar o azeite
   * exigiria acertar as dez.
   */
  fixedIngredients?: DietIngredient[]
  /** Observações do bloco fixo (a salada à vontade, a escolha da sobremesa). */
  fixedNotes?: string[]
}

/** Uma alternativa dentro de uma categoria de uma refeição: "Frango desfiado". */
export interface DietOption {
  id: string
  mealId: string
  /** 'protein' | 'carbohydrate' | 'options' — texto livre, não fixo no código. */
  category: string
  name: string
  order: number
  ingredients: DietIngredient[]
  /**
   * Linhas do `alternative`/`alternative_group` da fonte, pré-preenchidas com
   * quantidade 0 no registro — a troca acontece editando quantidade, não por
   * um seletor de escolha exclusiva.
   */
  alternativeIngredients?: DietIngredient[]
  alternativeLogic?: string
  notes?: string[]
  preparation?: string
}

/** Uma ocasião em que uma refeição foi registrada. */
export interface MealLog {
  id: string
  /** Meia-noite local do dia. */
  day: number
  mealId: string
  at: number
}

/** Um alimento efetivamente registrado dentro de um MealLog. */
export interface MealLogItem {
  id: string
  mealLogId: string
  /** Denormalizado do MealLog: soma o dia inteiro num único índice, sem N+1. */
  day: number
  foodId: string
  quantity: number
  unit: string
  /** Nutrição computada e congelada no momento do registro. */
  calories: number
  proteinG: number
  carbsG: number
  fatG: number
  /** false quando o alimento não tinha nutrição conhecida ou a unidade não batia com o base_unit — os quatro campos acima ficam 0. */
  nutritionKnown: boolean
}

/**
 * O dia, com as metas que valiam nele — mesmo motivo do HydrationDay: mudar a
 * meta agora não pode reescrever se um dia passado bateu ou não.
 *
 * Atenção ao nome: aqui `proteinG`, `carbsG` e `fatG` são a **meta** do dia, ao
 * contrário dos campos de mesmo nome no `MealLogItem`, que são o consumido.
 */
export interface NutritionDay {
  day: number
  kcalMin: number
  kcalMax: number
  /** Ausente nos dias gravados antes da meta de proteína existir. */
  proteinG?: number
  /** Ausentes nos dias gravados antes das metas de carboidrato e gordura existirem. */
  carbsG?: number
  fatG?: number
}

/**
 * Exercício é uma entidade global do catálogo. Treinos apenas o referenciam,
 * e todo SetLog guarda o exerciseId — é isso que faz o peso ser lembrado
 * em qualquer treino ou sessão.
 */
export interface Exercise {
  id: string
  name: string
  kind: ExerciseKind
  muscleGroup?: string
  notes?: string
  /** Foto já redimensionada; guardada como Blob para funcionar offline. */
  photo?: Blob
  photoUpdatedAt?: number
  /** Link para vídeo de execução, aberto fora do app. */
  videoUrl?: string
  /** Só para kind 'cardio'; ausente usa DEFAULT_CARDIO_FIELDS. */
  cardioFields?: CardioField[]
  /**
   * De quanto em quanto a carga sobe neste aparelho: 2,5 kg na barra, 1 kg num
   * haltere pequeno, 5 kg no leg press. Ausente usa DEFAULT_WEIGHT_STEP.
   */
  weightStep?: number
  /**
   * Prova da Arena que este exercício disputa. É o que liga a máquina da
   * academia aos personagens; ausente, o exercício fica fora da Arena.
   */
  prova?: ProvaId
  /**
   * Formas de fazer o mesmo movimento: o supino na barra, nos halteres, no
   * Smith. Cada uma guarda o próprio histórico de carga — 40 kg na barra não
   * dizem nada sobre o halter. Ausente ou vazia, o exercício tem uma forma só e
   * tudo funciona como antes delas existirem.
   */
  variants?: ExerciseVariant[]
  /**
   * A forma usada quando o treino não escolhe outra. É também a dona das
   * séries gravadas antes das formas existirem, que não sabem de qual forma
   * são. Ausente (ou apontando para uma forma removida) vale a primeira.
   */
  defaultVariantId?: string
  /**
   * Exercícios que podem entrar no lugar deste num dia de aparelho ocupado. A
   * relação é simétrica — `setExerciseEquivalents` grava dos dois lados —, mas
   * quem lê junta as duas direções mesmo assim, para um backup torto não
   * esconder a troca.
   */
  equivalents?: string[]
  archived: Flag
  createdAt: number
}

/** Uma forma de fazer o exercício: "Barra", "Halteres", "Smith". */
export interface ExerciseVariant {
  /** Único dentro do exercício; é o que os SetLog e os WorkoutItem guardam. */
  id: string
  name: string
}

/**
 * Foto de um personagem da Arena, escolhida no celular. O personagem em si
 * vive no código (db/characters.ts); só a imagem é do aparelho.
 */
export interface CharacterPhoto {
  /** O `id` do personagem no catálogo. */
  characterId: string
  photo: Blob
  updatedAt: number
}

/** Fim do ciclo do programa: por data-limite ou por número de sessões. */
export type Cycle =
  | { kind: 'date'; until: number }
  | { kind: 'sessions'; target: number }

/**
 * Uma bateria de treinos: "Treino de Agosto". Trocar de programa é arquivar o
 * atual e ativar outro — o plano antigo continua inteiro, só sai da frente.
 * Exatamente um programa fica ativo por vez.
 */
export interface Program {
  id: string
  name: string
  order: number
  /** 0 é o programa ativo; 1 é guardado. */
  archived: Flag
  createdAt: number
  cycle?: Cycle
  /** Renovar o ciclo é só reposicionar isto; zera a contagem de sessões. */
  cycleStartedAt?: number
}

/** Um treino: "Treino A", "Treino B"... sempre dentro de um programa. */
export interface Workout {
  id: string
  programId: string
  name: string
  order: number
  archived: Flag
  createdAt: number
  /**
   * Treino avulso — o aeróbico que entra além do A/B/C. Continua na lista e
   * pode ser iniciado a qualquer hora, mas a vez passa direto por ele e as
   * sessões dele não contam no ciclo do programa. Sem índice, por isso `true`
   * e não `Flag`; ausente quando o treino está na rotação.
   */
  outOfRotation?: true
}

export type Target =
  | { kind: 'reps'; value: number }
  | { kind: 'repsRange'; min: number; max: number }
  | { kind: 'time'; seconds: number }
  /** Prescrição de um trecho aeróbico: "4 min a 6% e 4,2 km/h". */
  | {
      kind: 'cardio'
      seconds?: number
      distance?: number
      speed?: number
      incline?: number
      resistance?: number
    }

/** Um exercício dentro de um treino. A prescrição fica nos blocos. */
export interface WorkoutItem {
  id: string
  workoutId: string
  exerciseId: string
  /**
   * Com que forma este treino faz o exercício: o Treino A no supino com barra,
   * o B com halteres. Ausente (ou apontando para uma forma removida) vale a
   * forma padrão do exercício.
   */
  variantId?: string
  order: number
}

/**
 * Tipos de bloco de séries. Só `working`, `cluster` e `top` valem como critério
 * de progressão de carga — a faixa de aquecimento e feeder existe para preparar,
 * não para medir evolução.
 */
export type BlockKind =
  | 'warmup'
  | 'feeder'
  | 'working'
  /** Working set fatiado: blocos curtos com um respiro entre eles. */
  | 'cluster'
  | 'top'
  | 'backoff'
  | 'drop'
  | 'amrap'
  /** Trecho de um set aeróbico: cada um com sua velocidade e inclinação. */
  | 'interval'

/**
 * Um grupo de séries com a mesma prescrição dentro de um exercício:
 * "Feeder Set 1 — 2 séries de 5 a 6 reps, intervalo de 1 min".
 */
export interface SetBlock {
  id: string
  workoutItemId: string
  order: number
  kind: BlockKind
  /** Vazio usa o rótulo automático ("Feeder Set 2"). */
  label?: string
  sets: number
  target: Target
  restSeconds?: number
  /** Preenchido quando o intervalo é uma faixa ("2 a 3 min"). */
  restSecondsMax?: number
  note?: string
}

/** Uma execução de um treino. */
export interface Session {
  id: string
  workoutId: string
  /** Snapshot do nome: a sessão sobrevive à renomeação ou exclusão do treino. */
  workoutName: string
  startedAt: number
  finishedAt?: number
  /**
   * Exercícios que a pessoa decidiu não fazer nesta sessão — `workoutItemId`,
   * a mesma chave que a tela usa para identificar a linha. Guardar o pulo aqui,
   * e não como uma série de zero repetições, mantém `setLogs` só com o que
   * aconteceu de fato: nenhum agregado — progressão, gráfico, volume — precisa
   * aprender a ignorar linha falsa.
   */
  skipped?: string[]
  /**
   * Trocas só desta sessão, por `workoutItemId`: a barra estava ocupada e o
   * supino saiu com halteres, ou entrou um equivalente no lugar. O plano do
   * treino não muda; amanhã o exercício volta como estava. Mora na sessão pelo
   * mesmo motivo do `skipped` — o treino atravessa recarregamentos da página.
   */
  swaps?: Record<string, SessionSwap>
  notes?: string
  feeling?: string
  strongPoints?: string
  improvePoints?: string
}

/** O que entrou no lugar do planejado numa sessão. */
export interface SessionSwap {
  /** O próprio exercício do treino, quando a troca é só da forma de fazer. */
  exerciseId: string
  /** Ausente vale a forma padrão do exercício escolhido. */
  variantId?: string
}

/** Uma série efetivamente executada. */
export interface SetLog {
  id: string
  sessionId: string
  /** O exercício que foi feito de fato — numa troca, o que entrou no lugar. */
  exerciseId: string
  /**
   * A forma em que foi feita. Ausente nas séries de antes das formas existirem
   * e nos exercícios de uma forma só; nesse caso a série conta para a forma
   * padrão. Ver `lib/variants.ts`.
   */
  variantId?: string
  /**
   * Feita numa troca temporária. Entra no histórico da forma (ou do
   * equivalente) e pré-preenche a próxima vez, mas fica fora da sugestão de
   * carga: troca de um dia é para não ficar sem treinar, não para medir
   * evolução. Sem índice, por isso `true` e não `Flag`.
   */
  swapped?: true
  workoutItemId: string
  blockId: string
  setIndex: number
  weight?: number
  reps?: number
  seconds?: number
  // Executado num trecho aeróbico; velocidade sempre em km/h, o ritmo é derivado.
  distance?: number
  speed?: number
  incline?: number
  resistance?: number
  heartRate?: number
  calories?: number
  note?: string
  /**
   * A pessoa marcou que a carga desta série pode subir: na próxima execução do
   * exercício, a mesma série vem com o peso daqui mais o passo do aparelho.
   * Independe da sugestão automática e não entra na contagem dela. Sem índice,
   * por isso `true` e não `Flag`; ausente quando não foi marcada.
   */
  increaseNext?: true
  /**
   * O contrário: na próxima vez a série vem com um passo a menos. Exclusiva com
   * `increaseNext` — ver `nextLoadOf`. São dois campos, e não um só com a
   * direção, porque `increaseNext` já existia nos aparelhos e nos backups, e
   * assim nada precisa ser convertido.
   */
  decreaseNext?: true
  completedAt: number
}

/** Para onde a pessoa marcou que a carga da série vai na próxima vez. */
export type NextLoad = 'subir' | 'diminuir'

/**
 * A marca da série. Quem grava é o `saveSetLog`, que nunca liga as duas; se um
 * arquivo estranho trouxer as duas, subir vence.
 */
export function nextLoadOf(log: SetLog | undefined): NextLoad | undefined {
  if (log?.increaseNext) return 'subir'
  if (log?.decreaseNext) return 'diminuir'
  return undefined
}

/** Formato da v1, onde a prescrição morava no próprio item do treino. */
type LegacyWorkoutItem = WorkoutItem & {
  sets?: number
  target?: Target
  restSeconds?: number
}

/** Formato da v2, onde a validade morava em cada treino. */
type LegacyWorkout = Workout & {
  cycle?: Cycle
  cycleStartedAt?: number
}

const monthFormatter = new Intl.DateTimeFormat('pt-BR', { month: 'long' })

/** "Treino de agosto" — nome de partida do programa, feito para ser trocado. */
export function defaultProgramName(at = Date.now()): string {
  return `Treino de ${monthFormatter.format(at)}`
}

class TreinoDB extends Dexie {
  exercises!: Table<Exercise, string>
  settings!: Table<Settings, string>
  drinks!: Table<Drink, string>
  containers!: Table<Container, string>
  drinkShortcuts!: Table<DrinkShortcut, string>
  drinkLogs!: Table<DrinkLog, string>
  hydrationDays!: Table<HydrationDay, number>
  foods!: Table<Food, string>
  dietMeals!: Table<DietMeal, string>
  dietOptions!: Table<DietOption, string>
  mealLogs!: Table<MealLog, string>
  mealLogItems!: Table<MealLogItem, string>
  nutritionDays!: Table<NutritionDay, number>
  programs!: Table<Program, string>
  workouts!: Table<Workout, string>
  workoutItems!: Table<WorkoutItem, string>
  setBlocks!: Table<SetBlock, string>
  sessions!: Table<Session, string>
  setLogs!: Table<SetLog, string>
  characterPhotos!: Table<CharacterPhoto, string>

  constructor() {
    super('treino-tracker')

    this.version(1).stores({
      exercises: 'id, name, kind, archived',
      workouts: 'id, order, archived',
      workoutItems: 'id, workoutId, exerciseId, [workoutId+order]',
      sessions: 'id, workoutId, startedAt, finishedAt',
      // O índice composto atende as duas consultas quentes: último peso do
      // exercício e a série histórica do gráfico de evolução.
      setLogs: 'id, sessionId, exerciseId, completedAt, [exerciseId+completedAt]',
    })

    this.version(2)
      .stores({
        setBlocks: 'id, workoutItemId, [workoutItemId+order]',
        setLogs:
          'id, sessionId, exerciseId, blockId, completedAt, [exerciseId+completedAt], [blockId+completedAt]',
      })
      .upgrade(async (tx) => {
        // Cada exercício da v1 tinha uma única prescrição: ela vira um bloco
        // working, e as séries já registradas passam a apontar para ele.
        const items = await tx.table<LegacyWorkoutItem>('workoutItems').toArray()
        const blockByItem = new Map<string, string>()

        const blocks: SetBlock[] = items.map((item) => {
          const id = newId()
          blockByItem.set(item.id, id)
          return {
            id,
            workoutItemId: item.id,
            order: 0,
            kind: 'working',
            sets: item.sets ?? 3,
            target: item.target ?? { kind: 'repsRange', min: 8, max: 12 },
            restSeconds: item.restSeconds,
          }
        })

        await tx.table('setBlocks').bulkAdd(blocks)

        await tx
          .table('workoutItems')
          .toCollection()
          .modify((item: LegacyWorkoutItem) => {
            delete item.sets
            delete item.target
            delete item.restSeconds
          })

        await tx
          .table('setLogs')
          .toCollection()
          .modify((log: SetLog) => {
            log.blockId = blockByItem.get(log.workoutItemId) ?? ''
          })
      })

    this.version(3)
      .stores({
        programs: 'id, order, archived',
        workouts: 'id, programId, order, archived, [programId+order]',
      })
      .upgrade(async (tx) => {
        // Os treinos soltos da v2 viram a primeira bateria, e a validade que
        // vivia em cada um sobe para ela.
        const workouts = await tx.table<LegacyWorkout>('workouts').toArray()

        // Só dá para herdar a validade se todos concordarem: com ciclos
        // divergentes não há como escolher qual deles manda, então o programa
        // nasce sem validade em vez de eleger um por conta própria.
        const comCiclo = workouts.filter((w) => w.cycle)
        const distintos = new Set(comCiclo.map((w) => JSON.stringify(w.cycle)))
        const herdado = distintos.size === 1 ? comCiclo[0] : undefined

        const now = Date.now()
        const program: Program = {
          id: newId(),
          name: defaultProgramName(now),
          order: 0,
          archived: 0,
          createdAt: now,
          cycle: herdado?.cycle,
          cycleStartedAt: herdado
            ? Math.min(...comCiclo.map((w) => w.cycleStartedAt ?? w.createdAt))
            : undefined,
        }

        await tx.table('programs').add(program)

        await tx
          .table('workouts')
          .toCollection()
          .modify((workout: LegacyWorkout) => {
            workout.programId = program.id
            delete workout.cycle
            delete workout.cycleStartedAt
          })
      })

    // Sem `.upgrade()`: não há dado a transformar. A tabela nasce vazia e a
    // leitura cai nos padrões enquanto ninguém salvar nada.
    this.version(4).stores({ settings: 'id' })

    // Idem: tabelas novas, sem dado antigo para converter. O catálogo é semeado
    // pelo `ensureHydrationCatalog`, que roda em toda abertura do app.
    this.version(5).stores({
      drinks: 'id, order, archived',
      containers: 'id, order, archived',
      drinkShortcuts: 'id, order, drinkId, containerId',
      drinkLogs: 'id, day, drinkId, [day+at]',
      hydrationDays: 'day',
    })

    // Idem: tabelas novas, sem dado antigo para converter. O catálogo de
    // dieta é semeado pelo `ensureDietCatalog`, que roda em toda abertura.
    this.version(6).stores({
      foods: 'id, order, archived',
      dietMeals: 'id, order',
      dietOptions: 'id, mealId, category, order, [mealId+category]',
      mealLogs: 'id, day, mealId, [day+at]',
      mealLogItems: 'id, mealLogId, day, foodId',
      nutritionDays: 'day',
    })

    // Troca da dieta prescrita. Sem mudança de schema: o que esta versão faz é
    // apagar o plano antigo para o `ensureDietCatalog` semear o novo na abertura
    // seguinte — ele só reseme quando `dietMeals` está vazia, e numa instalação
    // nova este `.upgrade()` nem roda.
    this.version(7)
      .stores({})
      .upgrade(async (tx) => {
        // Só o plano. `mealLogs`, `mealLogItems` e `nutritionDays` ficam: o que
        // foi comido e as metas que valiam em cada dia continuam valendo, e é
        // justamente por serem congelados que trocar a dieta não os invalida.
        await tx.table('dietMeals').clear()
        await tx.table('dietOptions').clear()

        await tx
          .table('settings')
          .toCollection()
          .modify((settings: Settings) => migrarMetasDaDieta(settings))
      })

    // Arena: tabela nova para as fotos dos personagens, e os exercícios do
    // catálogo inicial já ligados à prova deles. Só nesta subida de versão —
    // depois disso, desligar a prova de um exercício é escolha e fica. Numa
    // instalação nova quem liga é o seed.
    this.version(8)
      .stores({ characterPhotos: 'characterId' })
      .upgrade(async (tx) => {
        await tx
          .table('exercises')
          .toCollection()
          .modify((exercise: Exercise) => {
            const prova = PROVA_BY_SEED_NAME[exercise.name]
            if (!exercise.prova && prova) exercise.prova = prova
          })
      })

    // Provas novas do elenco do GTA VI (crucifixo, crossover, rosca com
    // halteres). Liga só o exercício do catálogo inicial que ganhou prova
    // agora — reaplicar a lista inteira religaria o que a pessoa desligou
    // depois da v8.
    this.version(9)
      .stores({})
      .upgrade(async (tx) => {
        await tx
          .table('exercises')
          .toCollection()
          .modify((exercise: Exercise) => {
            if (!exercise.prova && exercise.name === 'Crucifixo na máquina') {
              exercise.prova = 'crucifixo'
            }
          })
      })

    // A panturrilha em pé vira panturrilha máquina, e o catálogo ganha os
    // exercícios que faltavam. O seed só roda com o catálogo vazio, então quem
    // já usa o app recebe isto por aqui. A lista é uma cópia congelada: mexer
    // no seed depois não pode mudar o que esta versão fez.
    this.version(10)
      .stores({})
      .upgrade(async (tx) => {
        const table = tx.table('exercises')
        const exercises: Exercise[] = await table.toArray()
        const byName = new Map(exercises.map((e) => [normalizeSearchText(e.name), e]))

        const calf = byName.get(normalizeSearchText('Panturrilha em pé'))
        if (calf && !byName.has(normalizeSearchText('Panturrilha máquina'))) {
          await table.update(calf.id, { name: 'Panturrilha máquina' })
        }

        const added: [name: string, kind: ExerciseKind, muscleGroup: string, weightStep?: number][] = [
          ['Tríceps testa', 'reps', 'Tríceps'],
          ['Stiff', 'reps', 'Pernas'],
          ['Agachamento Smith', 'reps', 'Pernas'],
          ['Panturrilha no leg press', 'reps', 'Pernas', 5],
          ['Abdominal infra', 'reps', 'Core'],
          ['Abdominal oblíquo', 'reps', 'Core'],
        ]
        const now = Date.now()
        for (const [i, [name, kind, muscleGroup, weightStep]] of added.entries()) {
          const existing = byName.get(normalizeSearchText(name))
          if (existing) {
            // Arquivado com o mesmo nome: volta com o histórico, em vez de
            // nascer um gêmeo vazio ao lado dele.
            if (existing.archived) await table.update(existing.id, { archived: 0 })
            continue
          }
          const exercise: Exercise = {
            id: newId(),
            name,
            kind,
            muscleGroup,
            weightStep,
            archived: 0,
            createdAt: now + i,
          }
          await table.add(exercise)
        }
      })

    // A "Mesa / cadeira flexora" era a cadeira: fica com esse nome e o
    // histórico, e a mesa flexora ganha exercício próprio. As duas disputam a
    // mesma prova, como a remada curvada e a baixa. Entra também a remada
    // baixa com triângulo.
    this.version(11)
      .stores({})
      .upgrade(async (tx) => {
        const table = tx.table('exercises')
        const exercises: Exercise[] = await table.toArray()
        // "Mesa/cadeira", "Mesa / Cadeira": o espaço em volta da barra não conta.
        const key = (name: string) => normalizeSearchText(name).replace(/\s*\/\s*/g, '/')
        const byName = new Map(exercises.map((e) => [key(e.name), e]))

        const combined =
          byName.get(key('Mesa / cadeira flexora')) ?? byName.get(key('Cadeira / mesa flexora'))
        if (combined && !byName.has(key('Cadeira flexora'))) {
          await table.update(combined.id, { name: 'Cadeira flexora' })
          byName.set(key('Cadeira flexora'), combined)
        }

        const added: [name: string, muscleGroup: string, prova: ProvaId][] = [
          ['Cadeira flexora', 'Pernas', 'flexora'],
          ['Mesa flexora', 'Pernas', 'flexora'],
          ['Remada baixa com triângulo', 'Costas', 'remada'],
        ]
        const now = Date.now()
        for (const [i, [name, muscleGroup, prova]] of added.entries()) {
          const existing = byName.get(key(name))
          if (existing) {
            if (existing.archived) await table.update(existing.id, { archived: 0 })
            continue
          }
          const exercise: Exercise = {
            id: newId(),
            name,
            kind: 'reps',
            muscleGroup,
            prova,
            archived: 0,
            createdAt: now + i,
          }
          await table.add(exercise)
        }
      })

    // Elenco do Multiverse Gym (v3.9): as provas passam a seguir um a um os
    // exercícios do levantamento. Tudo por nome e só onde a pessoa não
    // escolheu nada — uma prova já escolhida nunca é trocada, salvo a remada
    // baixa, que a v8/v11 tinham posto na remada genérica.
    this.version(12)
      .stores({})
      .upgrade(async (tx) => {
        const table = tx.table('exercises')
        const exercises: Exercise[] = await table.toArray()
        const byName = new Map(exercises.map((e) => [normalizeSearchText(e.name), e]))
        const find = (name: string) => byName.get(normalizeSearchText(name))

        // Desenvolvimento e crucifixo inverso feitos na máquina, carga total:
        // ganham o nome do aparelho, e a versão com halteres vira exercício
        // próprio, por mão, como o levantamento estima.
        const renamed: [from: string, to: string, prova: ProvaId][] = [
          ['Desenvolvimento', 'Desenvolvimento máquina', 'desenvolvimento'],
          ['Crucifixo inverso', 'Crucifixo inverso máquina', 'crucifixo-inverso-maquina'],
        ]
        for (const [from, to, prova] of renamed) {
          const exercise = find(from)
          if (!exercise || find(to)) continue
          await table.update(exercise.id, { name: to, prova: exercise.prova ?? prova })
          byName.set(normalizeSearchText(to), { ...exercise, name: to })
        }

        const added: [name: string, muscleGroup: string, prova: ProvaId][] = [
          ['Desenvolvimento com halteres', 'Ombros', 'desenvolvimento-halteres'],
          ['Crucifixo inverso com halteres', 'Ombros', 'crucifixo-inverso'],
        ]
        const now = Date.now()
        for (const [i, [name, muscleGroup, prova]] of added.entries()) {
          const existing = find(name)
          if (existing) {
            if (existing.archived) await table.update(existing.id, { archived: 0 })
            continue
          }
          const exercise: Exercise = {
            id: newId(),
            name,
            kind: 'reps',
            muscleGroup,
            prova,
            weightStep: 1,
            archived: 0,
            createdAt: now + i,
          }
          await table.add(exercise)
        }

        // Ligações pelo nome. Cópia congelada: mexer nas provas depois não
        // pode mudar o que esta versão fez.
        const links: [name: string, prova: ProvaId][] = [
          ['Agachamento', 'agachamento'],
          ['Leg press unilateral', 'leg-press-unilateral'],
          ['Cadeira flexora', 'flexora'],
          ['Cadeira abdutora', 'abdutora'],
          ['Cadeira adutora', 'adutora'],
          ['Levantamento terra romano', 'terra-romano'],
          ['Elevações pélvicas', 'elevacao-pelvica'],
          ['Supino inclinado', 'supino-inclinado'],
          ['Crucifixo reto', 'crucifixo-reto'],
          ['Crucifixo inclinado', 'crucifixo-inclinado'],
          ['Puxada aberta pronada', 'puxada'],
          ['Puxada alta com triângulo', 'puxada-triangulo'],
          ['Remada baixa supinada', 'remada-baixa'],
          ['Remada curvada pronada', 'remada'],
          ['Elevações frontais', 'elevacao-frontal'],
          ['Elevações laterais', 'elevacao-lateral'],
          ['Elevação lateral', 'elevacao-lateral'],
          ['Rosca alternada no banco inclinado', 'rosca-inclinada'],
          ['Rosca direta com barra W', 'rosca'],
          ['Tríceps corda', 'triceps'],
          ['Tríceps francês', 'triceps-frances'],
          ['Abdominal prancha', 'prancha'],
        ]
        for (const [name, prova] of links) {
          const exercise = find(name)
          if (exercise && !exercise.prova) await table.update(exercise.id, { prova })
        }

        for (const name of ['Remada baixa', 'Remada baixa com triângulo']) {
          const exercise = find(name)
          if (exercise?.prova === 'remada') {
            await table.update(exercise.id, { prova: 'remada-baixa' })
          }
        }

        // Correção pedida: uma série da cadeira adutora (30/10/2026) foi
        // anotada como 195 kg; as outras três do mesmo cluster eram 95.
        const adductor = find('Cadeira adutora')
        if (adductor) {
          await tx
            .table('setLogs')
            .where('exerciseId')
            .equals(adductor.id)
            .modify((log: SetLog) => {
              if (log.weight === 195) log.weight = 95
            })
        }
      })
  }
}

export const db = new TreinoDB()
