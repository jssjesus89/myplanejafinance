-- Preferência de idioma do usuário (pt-BR padrão; en-US suportado).
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "locale" TEXT NOT NULL DEFAULT 'pt-BR';
