/**
 * Seed de referência — dados 100% anonimizados.
 *
 * Uso:
 *   npm run db:seed
 *
 * Variáveis opcionais:
 *   SEED_EMAIL    (default: demo@consultor.finance)
 *   SEED_PASSWORD (default: Demo@12345)
 *
 * O seed é idempotente para o usuário: se o e-mail já existir, ele não duplica
 * transações. Use apenas em ambientes de demonstração/homologação.
 */
import { PrismaClient, type CategoryKind, type DebtKind, type TransactionType } from "@prisma/client";
import bcrypt from "bcryptjs";
import { createHash, randomUUID } from "node:crypto";
import { DEFAULT_CATEGORIES } from "../src/lib/constants";

const prisma = new PrismaClient();

const SEED_EMAIL = process.env.SEED_EMAIL?.trim().toLowerCase() || "demo@consultor.finance";
const IS_PRODUCTION = process.env.NODE_ENV === "production";
const SEED_PASSWORD = process.env.SEED_PASSWORD || (IS_PRODUCTION ? "" : "Demo@12345");

const REFERENCE = {
  salary: 5929.94,
  advance: 2501.66,
  overdraftBalance: -4222.06,
  overdraftLimit: 14220.0,
  vehicleInstallment: 1390.06,
  vehicleRate: 0.0171,
  vehiclePaid: 38,
  vehicleTotal: 60,
  vehiclePayoff: 25637.87,
  vehicleOnTime: 30581.32,
  payrollOutstanding: 24300.0,
  payrollMin: 21067.15,
  payrollMax: 27510.48,
  payrollRate: 0.019,
  cardInvoice: 3894.54,
  futureInstallments: 1397.44,
  insurance: 249.39,
  donations: 175.0,
};

const CATEGORIES: { name: string; slug: string; color: string; icon: string; kind: CategoryKind }[] = [
  { name: "Salário e Proventos", slug: "salario", color: "#16a34a", icon: "Wallet", kind: "INCOME" },
  { name: "Reembolsos Corporativos", slug: "reembolsos", color: "#0d9488", icon: "BriefcaseBusiness", kind: "INCOME" },
  { name: "Outras Receitas", slug: "outras-receitas", color: "#10b981", icon: "TrendingUp", kind: "INCOME" },
  { name: "Manutenção carro", slug: "manutencao-carro", color: "#f97316", icon: "Wrench", kind: "EXPENSE" },
  { name: "Combustível", slug: "combustivel", color: "#eab308", icon: "Fuel", kind: "EXPENSE" },
  { name: "Deslocamento Uber", slug: "deslocamento-uber", color: "#0ea5e9", icon: "CarFront", kind: "EXPENSE" },
  { name: "Refeição", slug: "refeicao", color: "#ec4899", icon: "UtensilsCrossed", kind: "EXPENSE" },
  { name: "Alimentação", slug: "alimentacao", color: "#22c55e", icon: "ShoppingBasket", kind: "EXPENSE" },
  { name: "Viagens e Hospedagem", slug: "viagens-hospedagem", color: "#8b5cf6", icon: "Plane", kind: "EXPENSE" },
  { name: "Saúde e Farmácia", slug: "saude-farmacia", color: "#10b981", icon: "HeartPulse", kind: "EXPENSE" },
  {
    name: "Seguros, Taxas e Assinaturas",
    slug: "seguros-taxas-assinaturas",
    color: "#64748b",
    icon: "ShieldCheck",
    kind: "EXPENSE",
  },
  { name: "Compras e Outros", slug: "compras-outros", color: "#a855f7", icon: "ShoppingBag", kind: "BOTH" },
  { name: "Outros", slug: "outros", color: "#94a3b8", icon: "Shapes", kind: "EXPENSE" },
];

type SeedTransaction = {
  day: number;
  monthOffset: number;
  description: string;
  merchant?: string;
  amount: number;
  type: TransactionType;
  category: string;
  reimbursable?: boolean;
  source?: "MANUAL" | "CSV" | "OFX" | "PDF";
  installmentCurrent?: number;
  installmentTotal?: number;
};

const MONTHLY_TEMPLATE: SeedTransaction[] = [
  { day: 5, monthOffset: 0, description: "Salário líquido", merchant: "Empregador", amount: REFERENCE.salary, type: "INCOME", category: "salario" },
  { day: 20, monthOffset: 0, description: "Adiantamento salarial", merchant: "Empregador", amount: REFERENCE.advance, type: "INCOME", category: "salario" },
  { day: 8, monthOffset: 0, description: "Parcela veículo", merchant: "Banco Veículo", amount: -REFERENCE.vehicleInstallment, type: "EXPENSE", category: "manutencao-carro" },
  { day: 10, monthOffset: 0, description: "Seguro auto e residencial", merchant: "Seguradora", amount: -REFERENCE.insurance, type: "EXPENSE", category: "seguros-taxas-assinaturas" },
  { day: 12, monthOffset: 0, description: "Doação mensal", merchant: "ONG", amount: -REFERENCE.donations, type: "EXPENSE", category: "seguros-taxas-assinaturas" },
  { day: 3, monthOffset: 0, description: "Combustível posto", merchant: "Posto Shell", amount: -310.0, type: "EXPENSE", category: "combustivel" },
  { day: 15, monthOffset: 0, description: "Uber corporativo", merchant: "Uber", amount: -84.9, type: "EXPENSE", category: "deslocamento-uber", reimbursable: true },
  { day: 7, monthOffset: 0, description: "Supermercado", merchant: "Mercado", amount: -780.55, type: "EXPENSE", category: "alimentacao" },
  { day: 9, monthOffset: 0, description: "Almoço executivo", merchant: "Restaurante", amount: -46.0, type: "EXPENSE", category: "refeicao" },
  { day: 14, monthOffset: 0, description: "Farmácia", merchant: "Drogaria", amount: -128.4, type: "EXPENSE", category: "saude-farmacia" },
  { day: 16, monthOffset: 0, description: "Parcela fatura cartão", merchant: "Cartão de crédito", amount: -REFERENCE.futureInstallments, type: "EXPENSE", category: "compras-outros", installmentCurrent: 22, installmentTotal: 36 },
];

function fingerprint(date: Date, amount: number, description: string) {
  return createHash("sha256")
    .update(`${date.toISOString().slice(0, 10)}|${amount.toFixed(2)}|${description.toLowerCase()}`)
    .digest("hex");
}

async function main() {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL não configurada. O seed real exige PostgreSQL.");
  }

  if (IS_PRODUCTION && process.env.SEED_ALLOW_DEMO !== "true") {
    throw new Error(
      "Seed bloqueado em produção. Defina SEED_ALLOW_DEMO=true apenas se realmente quiser criar a conta de demonstração.",
    );
  }

  if (!SEED_PASSWORD || SEED_PASSWORD.length < 10) {
    throw new Error("Defina SEED_PASSWORD com pelo menos 10 caracteres antes de rodar o seed em produção.");
  }

  const existing = await prisma.user.findUnique({ where: { email: SEED_EMAIL } });
  if (existing) {
    // Provisionamento idempotente: garante todas as categorias padrão (incluindo
    // "Outros" e "Outras Receitas") e palavras-chave sem sobrescrever personalizações.
    let provisioned = 0;
    for (const category of CATEGORIES) {
      const keywords =
        DEFAULT_CATEGORIES.find((item) => item.slug === category.slug)?.keywords ?? [];
      const existingCategory = await prisma.category.findUnique({
        where: { userId_slug: { userId: existing.id, slug: category.slug } },
      });
      if (!existingCategory) {
        await prisma.category.create({
          data: { ...category, userId: existing.id, isDefault: true, keywords },
        });
        provisioned += 1;
      } else if (
        existingCategory.isDefault &&
        (existingCategory.keywords?.length ?? 0) === 0 &&
        keywords.length > 0
      ) {
        await prisma.category.update({
          where: { id: existingCategory.id },
          data: { keywords },
        });
      }
    }
    console.log(
      `Usuário ${SEED_EMAIL} já existe. Categorias padrão garantidas${provisioned ? ` (+${provisioned})` : ""}.`,
    );
    return;
  }

  const passwordHash = await bcrypt.hash(SEED_PASSWORD, 12);
  const user = await prisma.user.create({
    data: {
      firstName: "Demonstração",
      email: SEED_EMAIL,
      passwordHash,
      emailVerified: new Date(),
      acceptedTermsAt: new Date(),
      passwordUpdatedAt: new Date(),
    },
  });

  const categoryBySlug = new Map<string, string>();
  for (const category of CATEGORIES) {
    const keywords =
      DEFAULT_CATEGORIES.find((item) => item.slug === category.slug)?.keywords ?? [];
    const created = await prisma.category.create({
      data: { ...category, userId: user.id, isDefault: true, keywords },
    });
    categoryBySlug.set(created.slug, created.id);
  }

  await prisma.account.create({
    data: {
      userId: user.id,
      name: "Conta corrente",
      kind: "checking",
      balance: REFERENCE.overdraftBalance,
      overdraftLimit: REFERENCE.overdraftLimit,
      monthlyRate: 0.08,
    },
  });

  const debts: {
    name: string;
    kind: DebtKind;
    outstandingBalance: number;
    payoffBalance?: number;
    onTimeBalance?: number;
    installmentAmount?: number;
    monthlyRate: number;
    totalInstallments?: number;
    paidInstallments?: number;
    creditLimit?: number;
  }[] = [
    {
      name: "Financiamento do veículo",
      kind: "VEHICLE",
      outstandingBalance: REFERENCE.vehiclePayoff,
      payoffBalance: REFERENCE.vehiclePayoff,
      onTimeBalance: REFERENCE.vehicleOnTime,
      installmentAmount: REFERENCE.vehicleInstallment,
      monthlyRate: REFERENCE.vehicleRate,
      totalInstallments: REFERENCE.vehicleTotal,
      paidInstallments: REFERENCE.vehiclePaid,
    },
    {
      name: "Empréstimo consignado",
      kind: "PAYROLL_LOAN",
      outstandingBalance: REFERENCE.payrollOutstanding,
      payoffBalance: REFERENCE.payrollMax,
      onTimeBalance: REFERENCE.payrollMin,
      installmentAmount: 512.33,
      monthlyRate: REFERENCE.payrollRate,
      totalInstallments: 60,
      paidInstallments: 12,
    },
    {
      name: "Fatura do cartão de crédito",
      kind: "CREDIT_CARD",
      outstandingBalance: REFERENCE.cardInvoice,
      installmentAmount: REFERENCE.cardInvoice,
      monthlyRate: 0.1299,
      creditLimit: 9800,
    },
    {
      name: "Parcelas futuras do cartão",
      kind: "CREDIT_CARD",
      outstandingBalance: REFERENCE.futureInstallments,
      installmentAmount: REFERENCE.futureInstallments,
      monthlyRate: 0.1299,
      totalInstallments: 36,
      paidInstallments: 21,
    },
  ];

  for (const debt of debts) {
    await prisma.debt.create({ data: { userId: user.id, ...debt } });
  }

  const recurring = [
    { name: "Seguro auto e residencial", amount: REFERENCE.insurance, alertLevel: "keep", category: "seguros-taxas-assinaturas" },
    { name: "Doações", amount: REFERENCE.donations, alertLevel: "keep", category: "seguros-taxas-assinaturas" },
    { name: "Assinaturas digitais", amount: 89.9, alertLevel: "review", category: "seguros-taxas-assinaturas" },
    { name: "Academia", amount: 129.9, alertLevel: "review", category: "saude-farmacia" },
  ];

  for (const item of recurring) {
    await prisma.recurringExpense.create({
      data: {
        userId: user.id,
        name: item.name,
        amount: item.amount,
        frequency: "monthly",
        alertLevel: item.alertLevel,
        categoryId: categoryBySlug.get(item.category) ?? null,
      },
    });
  }

  await prisma.refundPocket.create({ data: { userId: user.id, balance: 0 } });

  const rules = [
    { key: "uber", category: "deslocamento-uber", reimbursable: true },
    { key: "posto shell", category: "combustivel", reimbursable: false },
    { key: "mercado", category: "alimentacao", reimbursable: false },
    { key: "restaurante", category: "refeicao", reimbursable: false },
    { key: "drogaria", category: "saude-farmacia", reimbursable: false },
  ];

  for (const rule of rules) {
    await prisma.merchantRule.create({
      data: {
        userId: user.id,
        merchantKey: rule.key,
        categoryId: categoryBySlug.get(rule.category) ?? null,
        reimbursable: rule.reimbursable,
      },
    });
  }

  const today = new Date();
  const rows: SeedTransaction[] = [];
  for (let offset = 5; offset >= 0; offset -= 1) {
    for (const template of MONTHLY_TEMPLATE) {
      rows.push({ ...template, monthOffset: -offset });
    }
    // Variações realistas para dar corpo aos gráficos.
    rows.push({
      day: 18,
      monthOffset: -offset,
      description: "Uber reembolsável",
      merchant: "Uber",
      amount: -(35 + ((offset * 7) % 40)),
      type: "EXPENSE",
      category: "deslocamento-uber",
      reimbursable: true,
      source: "CSV",
    });
    rows.push({
      day: 22,
      monthOffset: -offset,
      description: "Corrida Uber fora da RMSP",
      merchant: "Uber",
      amount: -(78 + ((offset * 11) % 55)),
      type: "EXPENSE",
      category: "deslocamento-uber",
      reimbursable: true,
      source: "OFX",
    });
  }

  let total = 0;
  for (const row of rows) {
    const occurredAt = new Date(today.getFullYear(), today.getMonth() + row.monthOffset, row.day, 12, 0, 0);
    const amount = Number(row.amount.toFixed(2));
    const description = row.description;

    const duplicate = await prisma.transaction.findFirst({
      where: {
        userId: user.id,
        cleanFingerprint: fingerprint(occurredAt, amount, description),
      },
      select: { id: true },
    });
    if (duplicate) continue;

    await prisma.transaction.create({
      data: {
        userId: user.id,
        type: row.type,
        description,
        merchant: row.merchant ?? null,
        amount,
        occurredAt,
        categoryId: categoryBySlug.get(row.category) ?? null,
        isReimbursable: Boolean(row.reimbursable),
        reimbursementStatus: row.reimbursable ? "PENDING" : "NONE",
        installmentCurrent: row.installmentCurrent ?? null,
        installmentTotal: row.installmentTotal ?? null,
        source: row.source ?? "MANUAL",
        cleanFingerprint: fingerprint(occurredAt, amount, description),
      },
    });
    total += 1;
  }

  await prisma.auditLog.create({
    data: {
      userId: user.id,
      action: "seed.created",
      metadata: { transactions: total, reference: "anonymized-v1", runId: randomUUID() },
    },
  });

  console.log(`Seed concluído para ${SEED_EMAIL}: ${total} transações, ${debts.length} dívidas.`);
  console.log("A senha não é exibida. Use o valor de SEED_PASSWORD configurado no ambiente.");
}

main()
  .catch((error) => {
    console.error("Falha no seed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
