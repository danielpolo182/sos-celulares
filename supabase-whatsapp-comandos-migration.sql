-- Comandos do responsável no WhatsApp (.pendencias, .consulta7 ..., .memoria ...)
-- Rodar inteiro no SQL Editor do Supabase. Pode rodar mais de uma vez sem problema.
--
-- 1) Número fixo de cada consulta: é o número que aparece na mensagem ("Consulta 7") e que o
--    responsável usa para responder (.consulta7 pode fazer por 380). Sem esta coluna as consultas
--    continuam funcionando como antes, mas os comandos de consulta avisam que falta este SQL.
ALTER TABLE wa_consultas ADD COLUMN IF NOT EXISTS numero INTEGER;

-- 2) Memória permanente (.memoria): resposta guardada sem data de validade.
--    Se a coluna já aceita vazio, este comando não muda nada.
ALTER TABLE wa_conhecimento ALTER COLUMN valido_ate DROP NOT NULL;

-- Faz a API do Supabase enxergar a coluna nova na hora
NOTIFY pgrst, 'reload schema';

-- Conferência: devem aparecer 2 linhas, as duas com is_nullable = YES
--   wa_conhecimento | valido_ate | timestamp with time zone | YES
--   wa_consultas    | numero     | integer                  | YES
SELECT table_name, column_name, data_type, is_nullable
FROM information_schema.columns
WHERE table_schema = 'public'
  AND ((table_name = 'wa_consultas' AND column_name = 'numero')
    OR (table_name = 'wa_conhecimento' AND column_name = 'valido_ate'))
ORDER BY table_name;

-- Para desfazer:
--   ALTER TABLE wa_consultas DROP COLUMN IF EXISTS numero;
