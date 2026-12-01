/**
 * Catálogo da Arena: as provas e os personagens que disputam cada uma.
 *
 * Fica no código, não no banco, como o seed da dieta: os números vêm junto com
 * o app e chegam a todo aparelho a cada versão. Só a foto do personagem é dado
 * do aparelho (tabela `characterPhotos`), porque é escolhida no celular.
 */

import { GTA6_CHARACTERS } from './catalog/gta6'
import { GTA_SA_CHARACTERS } from './catalog/gta-sa'
import { MULTIVERSE_CHARACTERS } from './catalog/multiverse'

/** Unidade em que a prova é medida — carga ou tempo segurado. */
export type ProvaUnit = 'kg' | 's'

/**
 * Movimentos padronizados. O exercício é por máquina ("Leg press da academia")
 * e tem id aleatório, então o personagem não tem como apontar para ele: os dois
 * se encontram na prova. O exercício escolhe a sua no formulário.
 *
 * O id é o que fica gravado no exercício e no catálogo — renomear o `name` é
 * livre, trocar o `id` desliga tudo o que apontava para ele.
 */
export const PROVAS = [
  // --- Peito
  { id: 'supino', name: 'Supino', unit: 'kg', inPhrase: 'no supino' },
  { id: 'supino-inclinado', name: 'Supino inclinado', unit: 'kg', inPhrase: 'no supino inclinado' },
  // Crucifixo do GTA VI (Chest Flys): máquina, carga total do stack.
  { id: 'crucifixo', name: 'Crucifixo máquina', unit: 'kg', inPhrase: 'no crucifixo máquina' },
  {
    id: 'crucifixo-reto',
    name: 'Crucifixo reto (por mão)',
    unit: 'kg',
    inPhrase: 'no crucifixo reto',
  },
  {
    id: 'crucifixo-inclinado',
    name: 'Crucifixo inclinado (por mão)',
    unit: 'kg',
    inPhrase: 'no crucifixo inclinado',
  },
  { id: 'crossover', name: 'Crossover na polia', unit: 'kg', inPhrase: 'no crossover' },
  // --- Pernas e glúteos
  { id: 'agachamento', name: 'Agachamento', unit: 'kg', inPhrase: 'no agachamento' },
  { id: 'leg-press', name: 'Leg press', unit: 'kg', inPhrase: 'no leg press' },
  {
    id: 'leg-press-unilateral',
    name: 'Leg press unilateral (por lado)',
    unit: 'kg',
    inPhrase: 'no leg press unilateral',
  },
  { id: 'extensora', name: 'Cadeira extensora', unit: 'kg', inPhrase: 'na cadeira extensora' },
  { id: 'flexora', name: 'Flexora', unit: 'kg', inPhrase: 'na flexora' },
  { id: 'abdutora', name: 'Cadeira abdutora', unit: 'kg', inPhrase: 'na cadeira abdutora' },
  { id: 'adutora', name: 'Cadeira adutora', unit: 'kg', inPhrase: 'na cadeira adutora' },
  // Terra convencional e terra romano são movimentos diferentes: o romano é
  // dobradiça de quadril, sem tirar a barra do chão a cada repetição.
  { id: 'terra', name: 'Levantamento terra', unit: 'kg', inPhrase: 'no levantamento terra' },
  {
    id: 'terra-romano',
    name: 'Levantamento terra romano',
    unit: 'kg',
    inPhrase: 'no terra romano',
  },
  {
    id: 'elevacao-pelvica',
    name: 'Elevação pélvica',
    unit: 'kg',
    inPhrase: 'na elevação pélvica',
  },
  { id: 'panturrilha', name: 'Panturrilha', unit: 'kg', inPhrase: 'na panturrilha' },
  // --- Costas
  { id: 'puxada', name: 'Puxada', unit: 'kg', inPhrase: 'na puxada' },
  {
    id: 'puxada-triangulo',
    name: 'Puxada com triângulo',
    unit: 'kg',
    inPhrase: 'na puxada com triângulo',
  },
  { id: 'remada', name: 'Remada curvada', unit: 'kg', inPhrase: 'na remada curvada' },
  { id: 'remada-baixa', name: 'Remada baixa', unit: 'kg', inPhrase: 'na remada baixa' },
  // --- Ombros
  // Máquina ou barra: a carga total. Com halteres é outra prova, por mão —
  // comparar o par com a máquina de alguém seria injusto para os dois lados.
  {
    id: 'desenvolvimento',
    name: 'Desenvolvimento máquina',
    unit: 'kg',
    inPhrase: 'no desenvolvimento máquina',
  },
  {
    id: 'desenvolvimento-halteres',
    name: 'Desenvolvimento com halteres (por mão)',
    unit: 'kg',
    inPhrase: 'no desenvolvimento com halteres',
  },
  {
    id: 'elevacao-frontal',
    name: 'Elevação frontal (por mão)',
    unit: 'kg',
    inPhrase: 'na elevação frontal',
  },
  {
    id: 'elevacao-lateral',
    name: 'Elevação lateral (por mão)',
    unit: 'kg',
    inPhrase: 'na elevação lateral',
  },
  {
    id: 'crucifixo-inverso-maquina',
    name: 'Crucifixo inverso máquina',
    unit: 'kg',
    inPhrase: 'no crucifixo inverso máquina',
  },
  {
    id: 'crucifixo-inverso',
    name: 'Crucifixo inverso com halteres (por mão)',
    unit: 'kg',
    inPhrase: 'no crucifixo inverso com halteres',
  },
  // --- Braços
  { id: 'rosca', name: 'Rosca com barra', unit: 'kg', inPhrase: 'na rosca com barra' },
  {
    id: 'rosca-halteres',
    name: 'Rosca com halteres (por mão)',
    unit: 'kg',
    inPhrase: 'na rosca com halteres',
  },
  {
    id: 'rosca-inclinada',
    name: 'Rosca alternada inclinada (por mão)',
    unit: 'kg',
    inPhrase: 'na rosca alternada inclinada',
  },
  { id: 'triceps', name: 'Tríceps na polia', unit: 'kg', inPhrase: 'no tríceps na polia' },
  { id: 'triceps-frances', name: 'Tríceps francês', unit: 'kg', inPhrase: 'no tríceps francês' },
  // --- Outros
  { id: 'kettlebell', name: 'Kettlebell swing', unit: 'kg', inPhrase: 'no kettlebell swing' },
  { id: 'prancha', name: 'Prancha', unit: 's', inPhrase: 'na prancha' },
] as const satisfies readonly {
  id: string
  name: string
  unit: ProvaUnit
  /** "no supino", "na prancha" — o artigo muda com a prova. */
  inPhrase: string
}[]

export type ProvaId = (typeof PROVAS)[number]['id']
export type Prova = (typeof PROVAS)[number]

export function getProva(id: string | undefined): Prova | undefined {
  return PROVAS.find((prova) => prova.id === id)
}

/**
 * Exercícios do catálogo inicial que já nascem ligados a uma prova. Só os
 * casos sem dúvida. Com halteres a carga costuma ser anotada por mão: o
 * desenvolvimento tem prova própria por mão. A rosca martelo fica de fora —
 * a rosca com halteres do jogo é outro movimento — e o supino inclinado
 * também; a pessoa liga se quiser.
 *
 * Quem já usa o app recebe as ligações novas por migração (db.ts): esta lista
 * só vale para instalação nova.
 */
export const PROVA_BY_SEED_NAME: Record<string, ProvaId> = {
  'Supino reto': 'supino',
  'Crucifixo na máquina': 'crucifixo',
  'Agachamento livre': 'agachamento',
  'Leg press': 'leg-press',
  'Puxada frontal': 'puxada',
  'Remada curvada': 'remada',
  'Remada baixa': 'remada-baixa',
  'Remada baixa com triângulo': 'remada-baixa',
  'Rosca direta': 'rosca',
  'Tríceps na polia': 'triceps',
  'Cadeira extensora': 'extensora',
  'Mesa flexora': 'flexora',
  'Cadeira flexora': 'flexora',
  'Panturrilha máquina': 'panturrilha',
  // Nome antigo da panturrilha máquina. Fica porque a migração da v8 lê esta
  // lista antes da v10 renomear o exercício.
  'Panturrilha em pé': 'panturrilha',
  'Desenvolvimento com halteres': 'desenvolvimento-halteres',
  'Elevação lateral': 'elevacao-lateral',
  'Crucifixo inverso com halteres': 'crucifixo-inverso',
  Prancha: 'prancha',
}

type Loads = Partial<Record<ProvaId, number>>

/** Um nível do personagem ("Força 3") e as cargas dele nesse nível. */
export interface CharacterLevel {
  level: number
  /** Mesma unidade de `Character.loads`. Prova ausente: não visto neste nível. */
  loads: Loads
  /** Faixa global deste nível ("Tier 3 alto"), quando muda de nível para nível. */
  tier?: string
}

export interface Character {
  /**
   * Slug estável ("kratos"). A foto escolhida no celular é guardada por ele:
   * trocar o id de um personagem perde a foto.
   */
  id: string
  name: string
  game: string
  /** A frase ou o feito que justifica os números — aparece no cartão. */
  feat?: string
  /**
   * Arquivo em `public/personagens/` (só o nome: "kratos.webp"). Para o dia em
   * que as imagens vierem com o app; a foto escolhida no celular tem
   * prioridade sobre ela. O repositório é público: só entra aqui imagem que
   * pode ser publicada.
   */
  image?: string
  /** Como o jogo chama os níveis: "Força" no GTA VI. Ausente, "Nível". */
  levelLabel?: string
  /**
   * Os níveis, cada um com as suas cargas. Nome, foto e frase são do
   * personagem e valem para todos — só os números mudam de nível para nível.
   * Basta um nível com carga para os níveis passarem a valer no lugar de
   * `loads`.
   */
  levels?: CharacterLevel[]
  /**
   * Cargas sem nível: o personagem inteiro num degrau só. Carga máxima numa
   * repetição, em kg — ou segundos, nas provas de tempo. Ausente é "não
   * disputa esta prova": nem todo personagem tem todas.
   */
  loads?: Loads
  /** Números ainda em revisão: a página do personagem avisa. */
  provisional?: boolean
  /**
   * Faixa global do levantamento Multiverse Gym ("Tier 1", "Tier 4 alto"):
   * onde o personagem fica na escala, do civil pouco treinado ao sobre-humano.
   * Um nível pode ter a sua própria (`CharacterLevel.tier`).
   */
  tier?: string
  /**
   * Cargas que são estimativa recreativa do levantamento — carga de trabalho
   * plausível para 6 a 12 repetições —, e não valor exibido no jogo. `'all'`
   * para o personagem inteiro; uma lista quando só parte é estimada (o CJ tem
   * supino e rosca do jogo e o resto estimado).
   */
  estimated?: 'all' | readonly ProvaId[]
}

/** A carga deste personagem nesta prova é estimativa, não valor do jogo? */
export function isEstimate(character: Character, prova: ProvaId): boolean {
  const { estimated } = character
  return estimated === 'all' || (estimated?.includes(prova) ?? false)
}

/**
 * Um degrau da Arena: um nível de um personagem, ou o personagem inteiro
 * quando ele não tem níveis. É com degraus que a escada e a média trabalham —
 * Jason na Força 2 e Jason na Força 4 disputam como rivais diferentes.
 */
export interface Rung {
  /** "gta6-jason#3" ou só "gta6-jason": chave estável para listas e vitórias. */
  key: string
  character: Character
  level?: number
  loads: Loads
  /** A faixa global deste degrau: a do nível, ou a do personagem. */
  tier?: string
}

export function rungsOf(character: Character): Rung[] {
  const levels = (character.levels ?? [])
    .filter((level) => Object.keys(level.loads).length > 0)
    .sort((a, b) => a.level - b.level)

  if (levels.length > 0) {
    return levels.map((level) => ({
      key: `${character.id}#${level.level}`,
      character,
      level: level.level,
      loads: level.loads,
      tier: level.tier ?? character.tier,
    }))
  }

  const loads = character.loads ?? {}
  return Object.keys(loads).length > 0
    ? [{ key: character.id, character, loads, tier: character.tier }]
    : []
}

/** "Força 3"; `undefined` para o personagem sem níveis. */
export function levelName(rung: Pick<Rung, 'character' | 'level'>): string | undefined {
  if (rung.level === undefined) return undefined
  // Espaço que não quebra: "Força" numa linha e "4" na outra parece outra coisa.
  return `${rung.character.levelLabel ?? 'Nível'}\u00a0${rung.level}`
}

/** "Jason Duval · Força 3" ou só "Jason Duval". */
export function rungName(rung: Rung): string {
  const level = levelName(rung)
  return level ? `${rung.character.name} · ${level}` : rung.character.name
}

/**
 * A ordem da Arena: do personagem mais fraco ao mais forte, pela faixa global
 * do levantamento. O CJ, que atravessa do Tier 2 ao 4, fica no meio. Quem não
 * está na lista vai para o fim, na ordem do arquivo.
 */
const TIER_ORDER = [
  'sh2-james',
  'aw-alan',
  're7-ethan',
  'tlou2-ellie',
  'dr-frank',
  'u4-nathan',
  'mp1-max',
  'y6-kiryu',
  'gtasa-cj',
  'gta6-lucia',
  'sottr-lara',
  'gta6-jason',
  'ak-batman',
]

function byTier(characters: Character[]): Character[] {
  const rank = (c: Character) => {
    const index = TIER_ORDER.indexOf(c.id)
    return index === -1 ? TIER_ORDER.length : index
  }
  return [...characters].sort((a, b) => rank(a) - rank(b))
}

/**
 * Os personagens, um arquivo por jogo em `catalog/`. Cada arquivo guarda os
 * números como vieram da fonte (libras, observações) e converte aqui na hora
 * de montar o personagem.
 */
export const CHARACTERS: Character[] = byTier([
  ...MULTIVERSE_CHARACTERS,
  ...GTA6_CHARACTERS,
  ...GTA_SA_CHARACTERS,
])

/** Todos os degraus da Arena, de todos os personagens. */
export const RUNGS: Rung[] = CHARACTERS.flatMap(rungsOf)

/**
 * Provas que pelo menos um personagem disputa. As outras podem ficar
 * escondidas nas telas (Ajustes → Arena); os exercícios ligados a elas não
 * mudam, e elas voltam sozinhas quando um personagem ganhar carga nelas.
 */
export const DISPUTED_PROVAS: ReadonlySet<ProvaId> = new Set(
  RUNGS.flatMap((rung) => Object.keys(rung.loads) as ProvaId[]),
)

/** A prova aparece nas telas com a opção atual de Ajustes? */
export function isProvaVisible(prova: ProvaId, showUndisputed: boolean): boolean {
  return showUndisputed || DISPUTED_PROVAS.has(prova)
}

export function getCharacter(id: string | undefined): Character | undefined {
  return CHARACTERS.find((character) => character.id === id)
}
