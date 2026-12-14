-- Categoria padrão de receitas "Outras Receitas", palavras-chave por categoria e backfill.
ALTER TABLE "Category" ADD COLUMN IF NOT EXISTS "keywords" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

-- Backfill idempotente das palavras-chave das categorias padrão existentes.
UPDATE "Category" AS c
SET "keywords" = v.keywords
FROM (VALUES
  ('salario', ARRAY['salario', 'provento', 'folha', 'pagamento', 'empregador', 'adiantamento']::TEXT[]),
  ('reembolsos', ARRAY['reembolso', 'estorno', 'corporativo', 'empresa', 'pix recebido']::TEXT[]),
  ('manutencao-carro', ARRAY['oficina', 'autopeca', 'autopecas', 'auto pecas', 'mecanica', 'borracharia', 'pneu', 'alinhamento', 'balanceamento', 'revisao', 'sem parar', 'semparar', 'pedagio', 'estacionamento', 'estacionamentos', 'lavagem', 'troca de oleo', 'oleo', 'funilaria', 'eletrica automotiva', 'concessionaria']::TEXT[]),
  ('combustivel', ARRAY['posto', 'gasolina', 'etanol', 'diesel', 'shell', 'ipiranga', 'petrobras', 'br mania', 'combustivel', 'abastecimento', 'posto br', 'posto shell']::TEXT[]),
  ('deslocamento-uber', ARRAY['uber', '99', '99app', 'taxi', 'cabify', 'indriver', 'corrida', 'mobilidade']::TEXT[]),
  ('refeicao', ARRAY['restaurante', 'lanchonete', 'fast food', 'ifood', 'rappi', 'delivery', 'pizza', 'hamburguer', 'burger', 'cafe', 'cafeteria', 'padaria', 'sushi', 'mcdonalds', 'burger king', 'subway', 'starbucks', 'bar ', 'churrascaria', 'alimentacao', 'refeicao', 'culinaria']::TEXT[]),
  ('alimentacao', ARRAY['supermercado', 'mercado', 'hipermercado', 'atacadao', 'assai', 'carrefour', 'pao de acucar', 'extra', 'sams club', 'hortifruti', 'acougue', 'padaria', 'mercearia', 'emporio', 'sacolao', 'feira']::TEXT[]),
  ('viagens-hospedagem', ARRAY['hotel', 'pousada', 'passagem', 'aerea', 'latam', 'gol', 'azul', 'booking', 'airbnb', 'locadora', 'localiza', 'movida', 'unidas', 'hospedagem', 'resort', 'turismo', 'decameron', 'trivago']::TEXT[]),
  ('saude-farmacia', ARRAY['farmacia', 'drogaria', 'drogasil', 'ultrafarma', 'consulta', 'exame', 'laboratorio', 'clinica', 'hospital', 'dentista', 'odonto', 'unimed', 'amil', 'hapvida', 'academia', 'fitness', 'psicologo']::TEXT[]),
  ('seguros-taxas-assinaturas', ARRAY['seguro', 'seguros', 'prestamista', 'tarifa', 'taxa', 'anuidade', 'iof', 'netflix', 'spotify', 'disney', 'amazon prime', 'youtube premium', 'icloud', 'google one', 'assinatura', 'mensalidade', 'streaming', 'seguro auto', 'seguro residencial', 'doacao', 'doacoes', 'ong']::TEXT[]),
  ('compras-outros', ARRAY['loja', 'varejo', 'shopee', 'mercado livre', 'mercadolivre', 'amazon', 'magazine', 'magalu', 'americanas', 'vestuario', 'roupa', 'calcado', 'eletronico', 'informatica', 'livraria', 'presente', 'variedades']::TEXT[])
) AS v(slug, keywords)
WHERE c."slug" = v.slug
  AND c."isDefault" = true
  AND cardinality(c."keywords") = 0;

-- Provisiona "Outras Receitas" para todas as contas existentes que ainda não a possuem.
INSERT INTO "Category" ("id", "userId", "name", "slug", "color", "icon", "kind", "isDefault", "keywords", "createdAt")
SELECT
  'cat_outras_receitas_' || md5(u."id"),
  u."id",
  'Outras Receitas',
  'outras-receitas',
  '#10b981',
  'TrendingUp',
  'INCOME'::"CategoryKind",
  true,
  ARRAY[]::TEXT[],
  CURRENT_TIMESTAMP
FROM "User" u
WHERE NOT EXISTS (
  SELECT 1 FROM "Category" c WHERE c."userId" = u."id" AND c."slug" = 'outras-receitas'
);
