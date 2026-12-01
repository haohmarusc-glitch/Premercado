-- Rearme por borda dos alertas simples (preço e técnico).
--
-- O alerta dispara quando a condição passa a valer e fica desarmado até ela
-- deixar de valer numa verificação. O cooldown de 4h continua como trava extra
-- para uma condição que oscila em volta do limiar.
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS armed boolean NOT NULL DEFAULT true;

-- Alerta que já disparou nas últimas 24h começa desarmado: ele já avisou, e
-- sem isto o deploy mandaria mais um e-mail de cada condição que segue valendo.
UPDATE alerts SET armed = false
 WHERE last_triggered_at > now() - interval '24 hours';
