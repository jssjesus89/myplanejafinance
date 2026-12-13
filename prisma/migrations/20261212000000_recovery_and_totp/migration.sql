-- Anti-replay do TOTP: guarda o último contador de 30s consumido.
ALTER TABLE "User" ADD COLUMN "totpLastUsedCounter" INTEGER;
