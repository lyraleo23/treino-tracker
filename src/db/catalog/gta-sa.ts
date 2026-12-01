import type { Character, ProvaId } from '../characters'
import { lbToKg, toLevels, type Sheet } from './sheet'

/**
 * GTA: San Andreas — do levantamento "Multiverse Gym Benchmark", v1.3
 * (nov/2026), seção 8 (Carl "CJ" Johnson). As academias têm quatro estações:
 * supino, halteres, esteira e bicicleta. Só as duas de carga entram aqui.
 *
 * O jogo mostra libras: elas ficam como valor primário nas listas abaixo, e a
 * conversão para kg é a matemática (1 lb = 0,45359237 kg), não os
 * arredondamentos de guias secundários.
 *
 * As dez cargas de cada estação são os níveis: a mais leve é o Nível 1, a
 * mais pesada o Nível 10, como no GTA VI.
 *
 * Os outros exercícios vêm do Multiverse Gym Benchmark v3.9, seção 17: o
 * jogo não tem carga para eles, e o levantamento estimou uma curva do Nível 1
 * (Muscle 5%) ao 10 (100%) — carga de trabalho para 6 a 12 repetições. São
 * ESTIMATIVAS RECREATIVAS e ficam marcadas assim na Arena.
 *
 * Fora da Arena: esteira e bicicleta têm 10 níveis cada, mas sem unidade
 * física (km/h, watts) para comparar com o seu treino; e o abdominal crunch,
 * em carga adicional sobre o peso do corpo.
 */

/** Barbell Bench Press (Medium Grip): 40 a 320 lb. */
const SUPINO_LB = [40, 60, 80, 100, 120, 160, 200, 240, 280, 320]

/**
 * Dumbbell Bicep Curl: 20 a 110 lb, de 10 em 10. O valor é por halter — a
 * fonte não esclarece, e a convenção do app é que rosca com halteres se anota
 * por halter, diferente da barra.
 */
const ROSCA_LB = [20, 30, 40, 50, 60, 70, 80, 90, 100, 110]

const CJ: Sheet = {
  supino: {
    game: 'Barbell Bench Press (Medium Grip)',
    kg: SUPINO_LB.map(lbToKg),
    status: 'confirmado',
  },
  'rosca-halteres': {
    game: 'Dumbbell Bicep Curl',
    kg: ROSCA_LB.map(lbToKg),
    status: 'associacao-provavel',
    note: 'Por halter, por decisão do usuário; a fonte não confirma a convenção.',
  },
}

/**
 * Estimativas da seção 17, Nível 1 a 10. O desenvolvimento do CJ está em carga
 * total (máquina/barra), diferente das fichas que o estimam por mão.
 */
const CJ_ESTIMADO: Sheet = {
  agachamento: { game: 'Agachamento', kg: [40, 55, 65, 80, 95, 105, 120, 135, 145, 160], status: 'estimativa', note: 'kg · estimativa fundamentada · confiança média' },
  'leg-press': { game: 'Leg press', kg: [80, 110, 140, 175, 205, 235, 265, 300, 330, 360], status: 'estimativa', note: 'kg · estimativa recreativa · confiança média' },
  'leg-press-unilateral': { game: 'Leg press unilateral', kg: [30, 40, 55, 65, 80, 90, 105, 115, 130, 140], status: 'estimativa', note: 'kg/lado · estimativa recreativa · confiança baixa' },
  extensora: { game: 'Cadeira extensora', kg: [15, 20, 25, 35, 40, 45, 50, 60, 65, 70], status: 'estimativa', note: 'kg · estimativa recreativa · confiança baixa' },
  flexora: { game: 'Mesa / cadeira flexora', kg: [15, 20, 25, 30, 35, 45, 50, 55, 60, 65], status: 'estimativa', note: 'kg · estimativa recreativa · confiança baixa' },
  abdutora: { game: 'Cadeira abdutora', kg: [20, 30, 40, 45, 55, 65, 75, 80, 90, 100], status: 'estimativa', note: 'kg · estimativa recreativa · confiança baixa' },
  adutora: { game: 'Cadeira adutora', kg: [20, 30, 40, 45, 55, 65, 75, 80, 90, 100], status: 'estimativa', note: 'kg · estimativa recreativa · confiança baixa' },
  'terra-romano': { game: 'Levantamento terra romano', kg: [40, 50, 65, 75, 90, 100, 115, 125, 140, 150], status: 'estimativa', note: 'kg · estimativa fundamentada · confiança média' },
  'elevacao-pelvica': { game: 'Elevações pélvicas', kg: [40, 55, 70, 85, 100, 120, 135, 150, 165, 180], status: 'estimativa', note: 'kg · estimativa recreativa · confiança baixa' },
  panturrilha: { game: 'Panturrilha em pé', kg: [25, 35, 45, 55, 65, 80, 90, 100, 110, 120], status: 'estimativa', note: 'kg · estimativa recreativa · confiança baixa' },
  'supino-inclinado': { game: 'Supino inclinado', kg: [15, 25, 35, 45, 55, 60, 70, 80, 90, 100], status: 'estimativa', note: 'kg · estimativa fundamentada · confiança média' },
  'crucifixo-reto': { game: 'Crucifixo reto', kg: [7.5, 10, 15, 17.5, 22.5, 25, 30, 32.5, 37.5, 40], status: 'estimativa', note: 'kg/mão · estimativa recreativa · confiança baixa' },
  'crucifixo-inclinado': { game: 'Crucifixo inclinado', kg: [7.5, 10, 12.5, 17.5, 20, 22.5, 25, 30, 32.5, 35], status: 'estimativa', note: 'kg/mão · estimativa recreativa · confiança baixa' },
  puxada: { game: 'Puxada aberta pronada', kg: [30, 40, 50, 65, 75, 85, 95, 110, 120, 130], status: 'estimativa', note: 'kg · estimativa fundamentada · confiança média' },
  'puxada-triangulo': { game: 'Puxada alta com triângulo', kg: [30, 40, 50, 60, 70, 85, 95, 105, 115, 125], status: 'estimativa', note: 'kg · estimativa fundamentada · confiança média' },
  'remada-baixa': { game: 'Remada baixa supinada', kg: [30, 40, 50, 65, 75, 85, 95, 110, 120, 130], status: 'estimativa', note: 'kg · estimativa fundamentada · confiança média' },
  remada: { game: 'Remada curvada pronada', kg: [25, 35, 45, 55, 65, 70, 80, 90, 100, 110], status: 'estimativa', note: 'kg · estimativa fundamentada · confiança média' },
  desenvolvimento: { game: 'Desenvolvimento', kg: [15, 20, 25, 35, 40, 45, 50, 60, 65, 70], status: 'estimativa', note: 'kg · estimativa recreativa · confiança baixa' },
  'elevacao-frontal': { game: 'Elevações frontais', kg: [5, 5, 10, 10, 15, 15, 20, 20, 25, 25], status: 'estimativa', note: 'kg/mão · estimativa recreativa · confiança baixa' },
  'elevacao-lateral': { game: 'Elevações laterais', kg: [5, 7.5, 10, 10, 12.5, 15, 17.5, 17.5, 20, 22.5], status: 'estimativa', note: 'kg/mão · estimativa recreativa · confiança baixa' },
  'crucifixo-inverso': { game: 'Crucifixo inverso', kg: [5, 10, 10, 15, 15, 20, 20, 25, 25, 30], status: 'estimativa', note: 'kg/mão · estimativa recreativa · confiança baixa' },
  'rosca-inclinada': { game: 'Rosca alternada no banco inclinado', kg: [5, 5, 10, 10, 15, 15, 20, 20, 25, 25], status: 'estimativa', note: 'kg/mão · estimativa fundamentada · confiança média' },
  rosca: { game: 'Rosca direta com barra W', kg: [10, 15, 20, 25, 30, 30, 35, 40, 45, 50], status: 'estimativa', note: 'kg · estimativa fundamentada · confiança média' },
  triceps: { game: 'Tríceps corda', kg: [15, 20, 25, 35, 40, 45, 50, 60, 65, 70], status: 'estimativa', note: 'kg · estimativa recreativa · confiança baixa' },
  'triceps-frances': { game: 'Tríceps francês', kg: [7.5, 10, 15, 17.5, 22.5, 25, 30, 32.5, 37.5, 40], status: 'estimativa', note: 'kg · estimativa recreativa · confiança baixa' },
  prancha: { game: 'Abdominal prancha', kg: [20, 40, 55, 75, 90, 110, 125, 145, 160, 180], status: 'estimativa', note: 'segundos · estimativa recreativa · confiança baixa' },
}

/** O tier de cada nível, da seção 31.1 do levantamento. */
const CJ_TIERS = [
  'Tier 2',
  'Tier 2',
  'Tier 2 alto',
  'Tier 3 baixo',
  'Tier 3',
  'Tier 3 alto',
  'Tier 3 alto',
  'Tier 4 baixo',
  'Tier 4 alto',
  'Tier 4 alto',
]

export const GTA_SA_CHARACTERS: Character[] = [
  {
    id: 'gtasa-cj',
    name: 'Carl "CJ" Johnson',
    game: 'GTA: San Andreas',
    feat: 'Treina nas academias de Los Santos, San Fierro e Las Venturas.',
    provisional: true,
    levels: toLevels({ ...CJ, ...CJ_ESTIMADO }).map((level, index) => ({
      ...level,
      tier: CJ_TIERS[index],
    })),
    estimated: Object.keys(CJ_ESTIMADO) as ProvaId[],
  },
]
