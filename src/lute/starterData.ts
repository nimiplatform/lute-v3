import { makeTermId, normalizeTermKey } from './tokenizer';
import type { Book, LanguageConfig, LuteStoreState, Term, TermStatus } from './types';

export const LANGUAGES: readonly LanguageConfig[] = [
  {
    id: 'es',
    name: 'Spanish',
    nativeName: 'Español',
    bcp47: 'es-ES',
    isSpaceDelimited: true,
    dictionaryUrlTemplate: 'https://www.wordreference.com/es/en/translation.asp?spen={term}',
  },
  {
    id: 'fr',
    name: 'French',
    nativeName: 'Français',
    bcp47: 'fr-FR',
    isSpaceDelimited: true,
    dictionaryUrlTemplate: 'https://www.wordreference.com/fren/{term}',
  },
  {
    id: 'de',
    name: 'German',
    nativeName: 'Deutsch',
    bcp47: 'de-DE',
    isSpaceDelimited: true,
    dictionaryUrlTemplate: 'https://www.wordreference.com/deen/{term}',
  },
  {
    id: 'ja',
    name: 'Japanese',
    nativeName: '日本語',
    bcp47: 'ja-JP',
    isSpaceDelimited: false,
    dictionaryUrlTemplate: 'https://jisho.org/search/{term}',
  },
  {
    id: 'en',
    name: 'English',
    nativeName: 'English',
    bcp47: 'en-US',
    isSpaceDelimited: true,
    dictionaryUrlTemplate: 'https://en.wiktionary.org/wiki/{term}',
  },
] as const;

export const LANGUAGES_BY_ID: Readonly<Record<string, LanguageConfig>> = Object.fromEntries(
  LANGUAGES.map((lang) => [lang.id, lang]),
);

export function getLanguageById(id: string): LanguageConfig {
  return LANGUAGES_BY_ID[id] ?? LANGUAGES[0];
}

const SEED_TIMESTAMP = '2026-01-15T09:00:00.000Z';

function seedTerm(
  languageId: string,
  text: string,
  status: TermStatus,
  translation: string,
  pronunciation = '',
  parent = '',
  tags: string[] = [],
  notes = '',
): Term {
  const normalizedText = normalizeTermKey(text);
  return {
    id: makeTermId(languageId, text),
    languageId,
    text,
    normalizedText,
    status,
    translation,
    pronunciation,
    parent,
    tags,
    notes,
    updatedAt: SEED_TIMESTAMP,
  };
}

export const STARTER_BOOKS: readonly Book[] = [
  {
    id: 'starter-es-madrid',
    languageId: 'es',
    title: 'Un café en Madrid',
    author: 'LUTE Graded Reader',
    level: 'A2–B1',
    source: 'starter',
    tags: ['starter', 'dialogue', 'madrid'],
    currentPage: 0,
    completedPages: [],
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    pages: [
      [
        'Cada madrugada, Elena camina por las calles tranquilas del Barrio de las Letras hasta una pequeña librería con olor a café recién hecho. Aunque la ciudad todavía duerme, el camarero ya prepara las tazas junto al ventanal. Elena abre su cuaderno azul y escucha la lluvia caer sobre los balcones.',
        'Sin embargo, hoy la mesa junto a la ventana está ocupada por un viajero desconocido. Sobre la madera descansan un mapa antiguo de Madrid y un libro gastado de cuentos. Cuando el viajero levanta la mirada, Elena reconoce una sonrisa familiar y deja su cuaderno sobre la silla.',
        '—¿No eres Tomás, el amigo de mi hermano? —pregunta Elena con sorpresa. El viajero cierra el mapa y empieza a sonreír. —¡Elena! Qué coincidencia tan increíble. Pensaba que vivías todavía en Valencia, sin embargo veo que sigues buscando historias en cada librería.',
      ].join('\n\n'),
      [
        'El camarero trae dos cafés con leche y un plato de tostadas calientes. Tomás explica que volvió a Madrid la semana pasada para restaurar manuscritos en una biblioteca histórica. Mientras hablan, Elena recuerda las tardes de verano en que leían novelas juntos y anotaban cada palabra nueva en un cuaderno compartido.',
        '—Todavía guardo aquel cuaderno —dice Tomás, sacando de su mochila unas páginas amarillentas llenas de notas a lápiz—. Aprender un idioma es como caminar por una ciudad desconocida: al principio cada esquina sorprende, pero poco a poco el mapa se vuelve claro.',
        'Antes de despedirse, prometen volver a la misma librería el domingo siguiente. Al salir a la calle luminosa, Elena siente que una conversación tranquila vale tanto como cien ejercicios de gramática.',
      ].join('\n\n'),
    ],
  },
  {
    id: 'starter-fr-carnet',
    languageId: 'fr',
    title: 'Le carnet oublié',
    author: 'LUTE Graded Reader',
    level: 'A2–B1',
    source: 'starter',
    tags: ['starter', 'paris', 'mystery'],
    currentPage: 0,
    completedPages: [],
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    pages: [
      [
        'Sous une pluie fine d’automne, Camille pousse la porte en bois d’une vieille librairie près de la Seine. Elle secoue son parapluie près de l’entrée et respire le parfum du papier ancien. Le libraire lui fait un signe chaleureux derrière une pile de romans.',
        'En cherchant un recueil de poèmes, Camille remarque un petit carnet rouge glissé entre deux étagères. Elle commence à feuilleter les pages couvertes d’une écriture soignée : des croquis de ponts parisiens, des phrases en marge et l’adresse d’un atelier de musique.',
        'Tout à coup, une carte postale tombe du carnet sur le parquet. Au dos, quelqu’un a écrit : « Si vous trouvez ce carnet, gardez la dernière page et retrouvez-moi au café des Deux Moulins. » Camille sourit avec curiosité et referme doucement le carnet.',
      ].join('\n\n'),
      [
        'Le lendemain matin, le soleil éclaire les toits gris de Paris. Camille marche le long du quai sans parapluie, le carnet rouge bien rangé dans son sac. Quand elle entre dans le café, un violoniste accorde son instrument près du comptoir.',
        'Elle pose le carnet sur la table et le musicien lève aussitôt les yeux avec soulagement. Il raconte qu’il note chaque mélodie entendue dans la rue pour composer un morceau d’hiver. En signe de remerciement, il joue quelques mesures douces tandis que Camille commande deux expressos.',
      ].join('\n\n'),
    ],
  },
  {
    id: 'starter-de-zug',
    languageId: 'de',
    title: 'Der Zug nach München',
    author: 'LUTE Graded Reader',
    level: 'A2–B1',
    source: 'starter',
    tags: ['starter', 'travel', 'rail'],
    currentPage: 0,
    completedPages: [],
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    pages: [
      [
        'Am frühen Morgen steht Lukas mit seinem schweren Koffer am Bahnhof in Nürnberg. Der Herbstnebel hängt noch über den Gleisen, aber auf der Anzeigetafel leuchtet sein Zug bereits pünktlich auf. Lukas sucht seinen Fensterplatz im ruhigen Abteil und legt seinen Mantel ab.',
        'Kurz vor der Abfahrt setzt sich eine ältere Dame mit einer Thermoskanne und einem dicken Roman gegenüber. Während der Zug langsam durch grüne Hügel und kleine Dörfer rollt, beginnen beide über Bücher und Reisen zu erzählen.',
        'Auf einmal bleibt der Zug mitten auf einer Brücke stehen. Durch den Lautsprecher erklärt der Schaffner, dass ein verspäteter Güterzug die Strecke kreuzt. Niemand wirkt ungeduldig; stattdessen schenkt die Dame warmen Pfefferminztee in zwei Becher ein.',
      ].join('\n\n'),
      [
        'Unterwegs zeigt die Dame Lukas alte Fotografien aus den Alpen und erklärt geduldig einige bayerische Ausdrücke, die er noch nie gehört hat. Lukas notiert die neuen Wörter sofort in sein kleines Heft, damit er sie später wiederholen kann.',
        'Als der Zug schließlich in den Hauptbahnhof von München einfährt, scheint die Sonne durch das Glasdach. Beim Aussteigen winken sie einander zu, und Lukas merkt, dass die kurze Verspätung der schönste Teil seiner Reise war.',
      ].join('\n\n'),
    ],
  },
  {
    id: 'starter-ja-shoten',
    languageId: 'ja',
    title: '雨の日の小さな書店',
    author: 'LUTE Graded Reader',
    level: 'N4–N3',
    source: 'starter',
    tags: ['starter', 'kyoto', 'reading'],
    currentPage: 0,
    completedPages: [],
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    pages: [
      [
        '土曜日の午後、静かな雨音が京都の古い通りに響いていた。健太は傘を閉じて、角にある小さな書店の木の扉を開けた。店内には温かいコーヒーの香りと、並んだ小説の紙の匂いが広がっている。',
        '店主の女性は穏やかに挨拶し、奥の窓辺にある読書テーブルを案内してくれた。健太は前から探していた短編集を手に取り、ゆっくりとページをめくり始めた。難しい漢字が出てくるたびに、メモ帳へ読み方と意味を書き留めるのが習慣だった。',
      ].join('\n\n'),
      [
        'しばらく読むうちに、ページの間に青い栞が挟まれていることに気づいた。その栞には「良い物語は静かな発見を連れてくる」と手書きで記されていた。健太は微笑みながら外を眺めると、雨はもう上がり、濡れた石畳に夕日が映っていた。',
        '書店を出る前、健太はその小説を購入し、次の週末もまたここへ来ようと心に決めた。毎日少しずつ読むことが、言葉を身につける一番確かな道だと感じたのである。',
      ].join('\n\n'),
    ],
  },
  {
    id: 'starter-en-tutorial',
    languageId: 'en',
    title: 'LUTE Quickstart Tutorial',
    author: 'LUTE v3 Guide',
    level: 'Starter',
    source: 'starter',
    tags: ['tutorial', 'guide'],
    currentPage: 0,
    completedPages: [],
    createdAt: SEED_TIMESTAMP,
    updatedAt: SEED_TIMESTAMP,
    pages: [
      [
        'Welcome to LUTE v3 — Learning Using Texts. Every word in a text is highlighted by your personal mastery level: soft blue means Unknown (0), warm peach is New (1), amber is Familiar (2), yellow is Learning (3), sage green is Almost Known (4), and clean unshaded text is Well Known (5) or Known.',
        'Click any word to open the Term Inspector on the right. Add a translation, pronunciation, root lemma, tags, or notes, and press keys 1 through 5 on your keyboard to grade it immediately. Every occurrence of that word updates across the entire book and library.',
        'To save a multi-word idiom or expression, hold Shift and click a second word in the same paragraph. When you want deeper context or fresh comprehensible input, open the optional AI Reading Coach to gloss tricky passages or generate an i+1 graded story reusing your learning words.',
      ].join('\n\n'),
    ],
  },
];

export function createStarterTerms(): Record<string, Term> {
  const list: Term[] = [
    // Spanish starter terms (mix of statuses 1..5 & 99 so first launch looks authentic!)
    seedTerm('es', 'madrugada', 1, 'early morning, dawn', 'ma-dru-GA-da', 'madrugada', ['time', 'noun'], 'Hours between midnight and sunrise.'),
    seedTerm('es', 'desconocido', 1, 'unknown, stranger', 'des-co-no-CI-do', 'desconocer', ['adjective', 'noun']),
    seedTerm('es', 'sin embargo', 2, 'however, nevertheless', 'sin em-BAR-go', '', ['connector', 'phrase'], 'Common contrast discourse marker.'),
    seedTerm('es', 'librería', 2, 'bookshop, bookstore', 'li-bre-RÍ-a', 'libro', ['place', 'false-friend'], 'False friend: library is biblioteca.'),
    seedTerm('es', 'camarero', 3, 'waiter, barista', 'ca-ma-RE-ro', 'camarero', ['people']),
    seedTerm('es', 'cuaderno', 3, 'notebook', 'cua-DER-no', 'cuaderno', ['object']),
    seedTerm('es', 'sonreír', 4, 'to smile', 'son-re-ÍR', 'sonreír', ['verb']),
    seedTerm('es', 'ventana', 4, 'window', 'ven-TA-na', 'ventana', ['noun']),
    seedTerm('es', 'ciudad', 5, 'city', 'ciu-DAD', 'ciudad', ['place']),
    seedTerm('es', 'café', 99, 'coffee / café', 'ca-FÉ', 'café', ['food']),
    seedTerm('es', 'el', 99, 'the (masc.)'),
    seedTerm('es', 'la', 99, 'the (fem.)'),
    seedTerm('es', 'de', 99, 'of, from'),
    seedTerm('es', 'en', 99, 'in, on'),
    seedTerm('es', 'y', 99, 'and'),
    seedTerm('es', 'un', 99, 'a, an'),
    seedTerm('es', 'una', 99, 'a, an (fem.)'),
    seedTerm('es', 'por', 99, 'through, by, for'),
    seedTerm('es', 'con', 99, 'with'),
    seedTerm('es', 'los', 99, 'the (masc. pl.)'),
    seedTerm('es', 'las', 99, 'the (fem. pl.)'),

    // French starter terms
    seedTerm('fr', 'feuilleter', 1, 'to leaf through, browse pages', 'fœ-jə-te', 'feuilleter', ['verb']),
    seedTerm('fr', 'tout à coup', 2, 'all of a sudden', 'tu-t‿a ku', '', ['phrase', 'connector']),
    seedTerm('fr', 'parapluie', 2, 'umbrella', 'pa-ʁa-plɥi', 'parapluie', ['noun']),
    seedTerm('fr', 'carnet', 3, 'notebook, sketchbook', 'kaʁ-nɛ', 'carnet', ['noun']),
    seedTerm('fr', 'librairie', 4, 'bookshop', 'li-bʁɛ-ʁi', 'librairie', ['place']),
    seedTerm('fr', 'pluie', 5, 'rain', 'plɥi', 'pluie', ['weather']),
    seedTerm('fr', 'le', 99, 'the (masc.)'),
    seedTerm('fr', 'la', 99, 'the (fem.)'),
    seedTerm('fr', 'de', 99, 'of, from'),
    seedTerm('fr', 'et', 99, 'and'),
    seedTerm('fr', 'un', 99, 'a, an'),
    seedTerm('fr', 'une', 99, 'a, an (fem.)'),

    // German starter terms
    seedTerm('de', 'auf einmal', 1, 'all at once, suddenly', 'aʊf ˈaɪnmaːl', '', ['phrase']),
    seedTerm('de', 'Verspätung', 1, 'delay', 'fɛɐ̯ˈʃpɛːtʊŋ', 'verspäten', ['travel']),
    seedTerm('de', 'Fensterplatz', 2, 'window seat', 'ˈfɛnstɐplats', 'Fenster', ['travel']),
    seedTerm('de', 'unterwegs', 3, 'on the way, en route', 'ʊntɐˈveːks', 'Weg', ['adverb']),
    seedTerm('de', 'Koffer', 4, 'suitcase', 'ˈkɔfɐ', 'Koffer', ['travel']),
    seedTerm('de', 'Bahnhof', 5, 'train station', 'ˈbaːnhoːf', 'Bahnhof', ['place']),
    seedTerm('de', 'der', 99, 'the (masc.)'),
    seedTerm('de', 'die', 99, 'the (fem./pl.)'),
    seedTerm('de', 'und', 99, 'and'),
    seedTerm('de', 'in', 99, 'in'),

    // Japanese starter terms
    seedTerm('ja', '雨音', 1, 'sound of rain', 'amaoto (あまおと)', '雨音', ['nature']),
    seedTerm('ja', '発見', 2, 'discovery', 'hakken (はっけん)', '発見', ['noun']),
    seedTerm('ja', '書店', 3, 'bookstore', 'shoten (しょてん)', '書店', ['place']),
    seedTerm('ja', '小説', 4, 'novel, fiction', 'shousetsu (しょうせつ)', '小説', ['reading']),
    seedTerm('ja', '静か', 5, 'quiet, peaceful', 'shizuka (しずか)', '静か', ['na-adj']),
    seedTerm('ja', 'ページ', 99, 'page', 'pēji', 'ページ', ['katakana']),

    // English tutorial starter terms
    seedTerm('en', 'comprehensible input', 2, 'language input slightly above current level (i+1)', '', '', ['phrase', 'pedagogy']),
    seedTerm('en', 'lemma', 1, 'dictionary headword / root form of an inflected word', 'LEM-uh', 'lemma', ['linguistics']),
    seedTerm('en', 'mastery', 3, 'comprehensive skill or deep familiarity', 'MAS-tuh-ree', 'master', ['learning']),
    seedTerm('en', 'idiom', 4, 'multi-word expression with figurative meaning', 'ID-ee-uhm', 'idiom', ['linguistics']),
    seedTerm('en', 'highlight', 5, 'mark text with a color to stand out', 'HY-lyt', 'highlight', ['reading']),
  ];

  const record: Record<string, Term> = {};
  for (const term of list) {
    record[term.id] = term;
  }
  return record;
}

export function createInitialStoreState(): LuteStoreState {
  return {
    schemaVersion: 1,
    activeLanguageId: 'es',
    activeBookId: STARTER_BOOKS[0].id,
    books: STARTER_BOOKS,
    terms: createStarterTerms(),
    theme: 'paper',
    fontSize: 19,
  };
}
