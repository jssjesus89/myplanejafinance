export type CategorySeed = {
  name: string;
  slug: string;
  color: string;
  icon: string;
  keywords: string[];
  kind?: "INCOME" | "EXPENSE" | "BOTH";
};

/**
 * Categorias padrão e o dicionário do motor de classificação.
 * O dicionário é aplicado sobre a descrição comercial limpa (pós-sanitização),
 * nunca sobre o texto bruto do extrato.
 */
export const DEFAULT_CATEGORIES: CategorySeed[] = [
  {
    name: "Salário e Proventos",
    slug: "salario",
    color: "#16a34a",
    icon: "Wallet",
    kind: "INCOME",
    keywords: ["salario", "provento", "folha", "pagamento", "empregador", "adiantamento"],
  },
  {
    name: "Reembolsos Corporativos",
    slug: "reembolsos",
    color: "#0d9488",
    icon: "BriefcaseBusiness",
    kind: "INCOME",
    keywords: ["reembolso", "estorno", "corporativo", "empresa", "pix recebido"],
  },
  {
    name: "Outras Receitas",
    slug: "outras-receitas",
    color: "#10b981",
    icon: "TrendingUp",
    kind: "INCOME",
    keywords: [],
  },
  {
    name: "Manutenção carro",
    slug: "manutencao-carro",
    color: "#f97316",
    icon: "Wrench",
    keywords: [
      "oficina", "autopeca", "autopecas", "auto pecas", "mecanica", "borracharia",
      "pneu", "alinhamento", "balanceamento", "revisao", "sem parar", "semparar",
      "pedagio", "estacionamento", "estacionamentos", "lavagem", "troca de oleo",
      "oleo", "funilaria", "eletrica automotiva", "concessionaria",
    ],
  },
  {
    name: "Combustível",
    slug: "combustivel",
    color: "#eab308",
    icon: "Fuel",
    keywords: [
      "posto", "gasolina", "etanol", "diesel", "shell", "ipiranga", "petrobras",
      "br mania", "combustivel", "abastecimento", "posto br", "posto shell",
    ],
  },
  {
    name: "Deslocamento Uber",
    slug: "deslocamento-uber",
    color: "#0ea5e9",
    icon: "CarFront",
    keywords: [
      "uber", "99", "99app", "taxi", "cabify", "indriver", "corrida", "mobilidade",
    ],
  },
  {
    name: "Refeição",
    slug: "refeicao",
    color: "#ec4899",
    icon: "UtensilsCrossed",
    keywords: [
      "restaurante", "lanchonete", "fast food", "ifood", "rappi", "delivery",
      "pizza", "hamburguer", "burger", "cafe", "cafeteria", "padaria", "sushi",
      "mcdonalds", "burger king", "subway", "starbucks", "bar ", "churrascaria",
      "alimentacao", "refeicao", "culinaria",
    ],
  },
  {
    name: "Alimentação",
    slug: "alimentacao",
    color: "#22c55e",
    icon: "ShoppingBasket",
    keywords: [
      "supermercado", "mercado", "hipermercado", "atacadao", "assai", "carrefour",
      "pao de acucar", "extra", "sams club", "hortifruti", "acougue", "padaria",
      "mercearia", "emporio", "sacolao", "feira",
    ],
  },
  {
    name: "Viagens e Hospedagem",
    slug: "viagens-hospedagem",
    color: "#8b5cf6",
    icon: "Plane",
    keywords: [
      "hotel", "pousada", "passagem", "aerea", "latam", "gol", "azul", "booking",
      "airbnb", "locadora", "localiza", "movida", "unidas", "hospedagem", "resort",
      "turismo", "decameron", "trivago",
    ],
  },
  {
    name: "Saúde e Farmácia",
    slug: "saude-farmacia",
    color: "#10b981",
    icon: "HeartPulse",
    keywords: [
      "farmacia", "drogaria", "drogasil", "ultrafarma", "consulta", "exame",
      "laboratorio", "clinica", "hospital", "dentista", "odonto", "unimed",
      "amil", "hapvida", "academia", "fitness", "psicologo",
    ],
  },
  {
    name: "Seguros, Taxas e Assinaturas",
    slug: "seguros-taxas-assinaturas",
    color: "#64748b",
    icon: "ShieldCheck",
    keywords: [
      "seguro", "seguros", "prestamista", "tarifa", "taxa", "anuidade", "iof",
      "netflix", "spotify", "disney", "amazon prime", "youtube premium", "icloud",
      "google one", "assinatura", "mensalidade", "streaming", "seguro auto",
      "seguro residencial", "doacao", "doacoes", "ong",
    ],
  },
  {
    name: "Compras e Outros",
    slug: "compras-outros",
    color: "#a855f7",
    icon: "ShoppingBag",
    keywords: [
      "loja", "varejo", "shopee", "mercado livre", "mercadolivre", "amazon",
      "magazine", "magalu", "americanas", "vestuario", "roupa", "calcado",
      "eletronico", "informatica", "livraria", "presente", "variedades",
    ],
  },
  {
    name: "Outros",
    slug: "outros",
    color: "#94a3b8",
    icon: "Shapes",
    kind: "EXPENSE",
    keywords: [],
  },
];

/** Municípios da Região Metropolitana de São Paulo (para flag de reembolso). */
export const RMSP_CITIES = new Set(
  [
    "sao paulo", "guarulhos", "osasco", "santo andre", "sao bernardo do campo",
    "sao caetano do sul", "diadema", "maua", "carapicuiba", "barueri",
    "jandira", "itapevi", "cotia", "taboao da serra", "embu das artes",
    "embu-guacu", "itapeguacu", "ferraz de vasconcelos", "suzano", "mogi das cruzes",
    "poa", "sao andre", "santana de parnaiba", "caieiras", "franco da rocha",
    "guararema", "santa isabel", "aruja", "biritiba-mirim", "salesopolis",
    "ribeirao pires", "rio grande da serra", "vargem grande paulista",
    "sao lourenco da serra", "juquitiba", "pirapora do bom jesus",
  ].map((c) => c.normalize("NFD").replace(/[\u0300-\u036f]/g, "")),
);

export const MONTHLY_REFERENCE = {
  salary: 5929.94,
  biweeklyAdvance: 2501.66,
  overdraftBalance: -4222.06,
  overdraftLimit: 14220.0,
  overdraftMonthlyRate: 0.08,
  vehicleInstallment: 1390.06,
  vehicleRate: 0.0171,
  vehicleRateAnnual: 0.2256,
  vehiclePaid: 38,
  vehicleTotal: 60,
  vehiclePayoff: 25637.87,
  vehicleOnTime: 30581.32,
  payrollMin: 21067.15,
  payrollMax: 27510.48,
  payrollRateMin: 0.019,
  payrollRateMax: 0.0237,
  cardInvoice: 3894.54,
  futureInstallments: 1397.44,
  insurance: 249.39,
  donations: 175.0,
} as const;

export const APP_NAME = "Consultor Financeiro";
export const SESSION_MAX_AGE_SECONDS = 15 * 24 * 60 * 60; // 15 dias
export const PASSWORD_MAX_AGE_DAYS = 15;
export const PASSWORD_HISTORY_SIZE = 3;
export const EMAIL_TOKEN_TTL_HOURS = 24;
export const MAX_LOGIN_ATTEMPTS = 5;
export const LOGIN_LOCK_MINUTES = 15;

export const SENSITIVE_REDACTION_NOTICE =
  "Dados bancários, CPF e identificadores pessoais removidos localmente antes do envio.";
