import {
  pgTable,
  serial,
  text,
  timestamp,
  numeric,
  boolean,
  integer,
  jsonb,
  index,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Helper: numeric(15,4) com tipo TypeScript `number` para compatibilidade
// com o código existente (operações aritméticas e comparações).
// O PostgreSQL armazena com precisão fixa; JS lê como string e coerce
// automaticamente em aritméticas, mas .$type<number>() sinaliza isso ao TS.
const money = (col: string) => numeric(col, { precision: 15, scale: 4 }).$type<number>();

export const usersTable = pgTable("users", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  // Conta "seed" criada pelo backfill de migração pra dono do login original --
  // fica com senha aleatória inutilizável até o dono reivindicar via
  // /auth/claim-seed-account (ver ensure-schema.ts). Novos cadastros normais
  // já nascem com isClaimed=true.
  isClaimed: boolean("is_claimed").notNull().default(true),
  // Vê o menu Runs (histórico de execuções do agente) e a lista completa de
  // runs -- gerenciado só via SQL/backfill do dono seed por enquanto, sem
  // tela de administração pra promover outras contas.
  isAdmin: boolean("is_admin").notNull().default(false),
  // Rastreio de atividade pra tela de administração de usuários -- atualizado
  // a cada heartbeat do frontend (ver routes/activity.ts). lastPath é a rota
  // do FRONTEND (ex: "/portfolio"), não a rota da API.
  lastSeenAt: timestamp("last_seen_at"),
  lastPath: text("last_path"),
  // Caixa disponível (USD não investido) por modo de carteira, por usuário —
  // "Disponível para investir" da corretora. Entra no Patrimônio total, não no
  // investido. Fica no usuário (não no settings global) pra não vazar entre contas.
  cashReal: money("cash_real").notNull().default(0),
  cashSimulated: money("cash_simulated").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export type User = typeof usersTable.$inferSelect;

export const reportsTable = pgTable("reports", {
  id: serial("id").primaryKey(),
  date: text("date").notNull(),
  content: text("content").notNull(),
  tickers: text("tickers").array().notNull().default([]),
  mode: text("mode").notNull().default("daily"), // daily | premarket | portfolio | coal | ai | news | exit_plan | alerts | veredito | consensus
  // Dono do relatório -- null pros modos "de casa" (daily/premarket/coal/ai/
  // news/alerts/scheduled/manual), que seguem compartilhados por todo mundo
  // igual sempre foram. Preenchido só pros modos derivados da carteira de
  // QUEM disparou a run (portfolio/veredito), pra essas rotas não vazarem
  // holdings de um usuário pro relatório que outro usuário vê (ver runner.ts
  // getPortfolioTickers -- antes buscava a carteira de todo mundo junta).
  userId: integer("user_id").references(() => usersTable.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("idx_reports_date").on(t.date),
  index("idx_reports_mode").on(t.mode),
  index("idx_reports_user_id").on(t.userId),
]);

export const insertReportSchema = createInsertSchema(reportsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertReport = z.infer<typeof insertReportSchema>;
export type Report = typeof reportsTable.$inferSelect;

export const observationsTable = pgTable("observations", {
  id: serial("id").primaryKey(),
  ticker: text("ticker").notNull(),
  date: text("date").notNull(),
  summary: text("summary").notNull(),
  sentiment: text("sentiment").notNull().default("neutral"),
  priceAtObservation: money("price_at_observation"),
  userNotes: text("user_notes"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("idx_observations_ticker").on(t.ticker),
  index("idx_observations_ticker_created").on(t.ticker, t.createdAt),
]);

export const insertObservationSchema = createInsertSchema(observationsTable).omit(
  {
    id: true,
    createdAt: true,
    updatedAt: true,
  },
);
export type InsertObservation = z.infer<typeof insertObservationSchema>;
export type Observation = typeof observationsTable.$inferSelect;

export const agentRunsTable = pgTable("agent_runs", {
  id: serial("id").primaryKey(),
  startedAt: timestamp("started_at").defaultNow().notNull(),
  finishedAt: timestamp("finished_at"),
  status: text("status").notNull().default("running"), // running | success | failed
  trigger: text("trigger").notNull().default("manual"), // manual | scheduled | premarket | portfolio | coal | ai | news | exit_plan | alerts | veredito | consensus
  mode: text("mode").notNull().default("daily"), // daily | premarket | portfolio | coal | ai | news | exit_plan | alerts | veredito | consensus
  durationMs: integer("duration_ms"),
  errorMessage: text("error_message"),
  // Uso de LLM da run (agregado de todos os provedores/modelos, via linha USAGE: do agente)
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  cacheReadTokens: integer("cache_read_tokens"),
  cacheWriteTokens: integer("cache_write_tokens"),
  costUsd: numeric("cost_usd", { precision: 12, scale: 6 }).$type<number>(),
  llmProvider: text("llm_provider"),
  llmModel: text("llm_model"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("idx_agent_runs_status").on(t.status),
  index("idx_agent_runs_started_at").on(t.startedAt),
]);

export type AgentRun = typeof agentRunsTable.$inferSelect;

export const settingsTable = pgTable("settings", {
  id: serial("id").primaryKey(),
  notifyEmail: text("notify_email").notNull(),
  scheduleEnabled: boolean("schedule_enabled").notNull().default(true),
  scheduleHour: integer("schedule_hour").notNull().default(8),
  scheduleMinute: integer("schedule_minute").notNull().default(30),
  tickers: text("tickers")
    .array()
    .notNull()
    .default(["NVDA", "SMCI", "MU", "INTC", "GOOGL", "ARM", "TSLA"]),
  premarketEnabled: boolean("premarket_enabled").notNull().default(false),
  premarketIntervalMin: integer("premarket_interval_min").notNull().default(60),
  premarketWindowStartHour: integer("premarket_window_start_hour").notNull().default(8),
  premarketWindowEndHour: integer("premarket_window_end_hour").notNull().default(10),
  // Caixa disponível (USD não investido) por modo de carteira — "Disponível
  // para investir" da corretora. Entra no Patrimônio total, não no investido.
  cashReal: money("cash_real").notNull().default(0),
  cashSimulated: money("cash_simulated").notNull().default(0),
  // Controle de custo do agente LLM: provedor manual (null = ordem padrão,
  // anthropic primeiro), teto diário (USD, horário de Brasília) do provedor
  // primário e provedor barato usado depois que o teto é atingido.
  agentProvider: text("agent_provider"),
  dailyBudgetUsd: numeric("daily_budget_usd", { precision: 10, scale: 2 }).$type<number>(),
  cheapProvider: text("cheap_provider").notNull().default("gemini"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export type Settings = typeof settingsTable.$inferSelect;

export const alertsTable = pgTable("alerts", {
  id: serial("id").primaryKey(),
  symbol: text("symbol").notNull(),
  // 'price' (usa thresholdPrice ou thresholdPct, comportamento original) |
  // 'rsi' (usa thresholdValue como nivel de RSI 0-100) |
  // 'macd' (condition 'above' = histograma bullish, 'below' = bearish, sem threshold) |
  // 'sma20' | 'sma50' (condition 'above'/'below' = preco cruzou a media, sem threshold)
  indicator: text("indicator").notNull().default("price"),
  condition: text("condition").notNull(), // 'above' | 'below'
  thresholdPct: money("threshold_pct"),
  thresholdPrice: money("threshold_price"),
  thresholdValue: money("threshold_value"), // generico: nivel de RSI etc.
  // Alerta com MAIS DE UMA condicao (E): dispara so quando todas passam na
  // mesma verificacao. Ex.: preco > 365 E rvol > 1.2.
  //
  // `[]` NAO significa "dispara sempre": as linhas antigas ficam vazias de
  // proposito -- a migracao adiciona a coluna e nao reescreve nada, e a
  // conversao do formato antigo acontece na LEITURA
  // (alert-conditions.ts::condicoesDoAlerta). A precedencia de threshold_price
  // sobre threshold_pct nao e' expressavel em SQL sem virar terceira copia de
  // uma regra que ja quebrou com duas, e uma migracao que escreva a condicao
  // errada num alerta que manda e-mail sobre dinheiro real e' dificil de
  // desfazer.
  conditions: jsonb("conditions").$type<Array<{
    indicator: string;
    op: "above" | "below";
    value?: number | null;
  }>>().notNull().default([]),
  // Avaliar so' depois de 16:00 ET, com preco de fechamento e RVOL do dia
  // inteiro. E' a opcao mais confiavel para alerta de CONFIRMACAO: o RVOL fica
  // instavel ate' ~10h30 ET mesmo depois dos 30 minutos que o guarda de
  // abertura cobre.
  confirmAtClose: boolean("confirm_at_close").notNull().default(false),
  // Disparar uma vez e desativar, em vez de respeitar o cooldown de 4h.
  fireOnce: boolean("fire_once").notNull().default(false),
  // Nota/origem em texto livre (ex.: "Chat 25/09 -- confirmacao de reversao").
  // Vai no corpo do e-mail: tres meses depois, "por que criei este alerta?" nao
  // tem resposta em lugar nenhum sem isto.
  note: text("note"),
  enabled: boolean("enabled").notNull().default(true),
  // Rearme por borda: o alerta dispara quando a condição PASSA a valer e só
  // volta a poder disparar depois que ela deixar de valer numa verificação.
  // Sem isto, uma condição que fica verdadeira por semanas (NBIS abaixo de
  // $190 desde 15/10) reenviava e-mail a cada fim de cooldown, 24h por dia.
  armed: boolean("armed").notNull().default(true),
  lastTriggeredAt: timestamp("last_triggered_at"),
  // Dono do alerta -- nullable pra permitir o ALTER TABLE em cima de linhas
  // existentes; o backfill de migração preenche as linhas antigas com o
  // usuário seed (ver ensure-schema.ts).
  userId: integer("user_id").references(() => usersTable.id, { onDelete: "cascade" }),
  // E-mail que recebe a notificação deste alerta especificamente, definido
  // no momento da criação (default: e-mail de login do usuário) -- lido
  // direto daqui no disparo, sem consultar settings/users de novo.
  notifyEmail: text("notify_email"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("idx_alerts_symbol").on(t.symbol),
  index("idx_alerts_enabled").on(t.enabled),
  index("idx_alerts_user_id").on(t.userId),
]);

export type Alert = typeof alertsTable.$inferSelect;

export const alertFiringsTable = pgTable("alert_firings", {
  id: serial("id").primaryKey(),
  alertId: integer("alert_id")
    .notNull()
    .references(() => alertsTable.id, { onDelete: "cascade" }),
  symbol: text("symbol").notNull(),
  indicator: text("indicator").notNull().default("price"),
  condition: text("condition").notNull(),
  thresholdPct: money("threshold_pct"),
  thresholdPrice: money("threshold_price"),
  thresholdValue: money("threshold_value"),
  valueAtFiring: money("value_at_firing"), // valor do indicador tecnico no momento do disparo (ex: RSI)
  changePctAtFiring: money("change_pct_at_firing"),
  priceAtFiring: money("price_at_firing"),
  // Retrato das condicoes NO MOMENTO do disparo, com o valor lido de cada uma.
  // As colunas threshold_* acima guardam so' uma condicao e nao tem onde por o
  // RVOL: sem isto o historico de um alerta composto nao diz com que numeros ele
  // disparou, que e' a unica pergunta que se faz a um historico de alerta.
  conditions: jsonb("conditions").$type<Array<{
    condicao: { indicator: string; op: "above" | "below"; value?: number | null };
    atual: number | null;
    satisfeita: boolean;
    motivo?: string;
  }>>().notNull().default([]),
  // A SESSAO que este disparo confirma, num alerta de "avaliar no fechamento".
  // Nao e' redundante com fired_at: numa confirmacao ATRASADA os dois divergem
  // (fechamento de sexta confirmado na manha de segunda). E' por esta coluna
  // que o disparo duplicado e' impedido -- deduplicar por fired_at erra os dois
  // lados. NULL em alerta intradiario, que nao confirma sessao nenhuma.
  sessionDate: text("session_date"),
  firedAt: timestamp("fired_at").defaultNow().notNull(),
}, (t) => [
  index("idx_alert_firings_alert_id").on(t.alertId),
  index("idx_alert_firings_symbol").on(t.symbol),
  index("idx_alert_firings_fired_at").on(t.firedAt),
]);

export type AlertFiring = typeof alertFiringsTable.$inferSelect;

export const chatSessionsTable = pgTable("chat_sessions", {
  id: serial("id").primaryKey(),
  title: text("title").notNull().default("Nova conversa"),
  // Dono da conversa -- nullable pra permitir o ALTER TABLE em cima de linhas
  // existentes; o backfill de migração preenche as linhas antigas com o
  // usuário seed (ver ensure-schema.ts).
  userId: integer("user_id").references(() => usersTable.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("idx_chat_sessions_user_id").on(t.userId),
]);

export type ChatSession = typeof chatSessionsTable.$inferSelect;

export const chatMessagesTable = pgTable("chat_messages", {
  id: serial("id").primaryKey(),
  sessionId: integer("session_id")
    .notNull()
    .references(() => chatSessionsTable.id, { onDelete: "cascade" }),
  role: text("role").notNull(),
  content: text("content").notNull(),
  // Uso de LLM da resposta (só preenchido em mensagens role=assistant, via
  // linha USAGE: emitida por run_chat_stream -- mesmo padrão de agent_runs).
  inputTokens: integer("input_tokens"),
  outputTokens: integer("output_tokens"),
  cacheReadTokens: integer("cache_read_tokens"),
  cacheWriteTokens: integer("cache_write_tokens"),
  costUsd: numeric("cost_usd", { precision: 12, scale: 6 }).$type<number>(),
  llmProvider: text("llm_provider"),
  llmModel: text("llm_model"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("idx_chat_messages_session_id").on(t.sessionId, t.createdAt),
]);

export type ChatMessage = typeof chatSessionsTable.$inferSelect;

export const portfolioPositionsTable = pgTable("portfolio_positions", {
  id: serial("id").primaryKey(),
  ticker: text("ticker").notNull(),
  quantity: money("quantity").notNull(),
  avgCost: money("avg_cost").notNull(),
  investedAmount: money("invested_amount").notNull(),
  // Dividendos recebidos acumulados nesta posição, informados manualmente.
  // Entram no patrimônio total e no P&L total como retorno realizado.
  dividends: money("dividends").notNull().default(0),
  // Marca a posição como ETF/fundo (vs ação). Usado só pra separar os valores
  // de "ações" e "ETFs" no Patrimônio total. Informado manualmente.
  isEtf: boolean("is_etf").notNull().default(false),
  firstPurchaseDate: text("first_purchase_date").notNull(),
  notes: text("notes"),
  isSimulated: boolean("is_simulated").notNull().default(false),
  downAlertPcts: integer("down_alert_pcts").array().notNull().default([10, 15, 20, 30]),
  upAlertPcts: integer("up_alert_pcts").array().notNull().default([10, 15, 20, 30, 40, 50]),
  // Dono da posição -- nullable pra permitir o ALTER TABLE em cima de linhas
  // existentes; o backfill de migração preenche as linhas antigas com o
  // usuário seed (ver ensure-schema.ts).
  userId: integer("user_id").references(() => usersTable.id, { onDelete: "cascade" }),
  // E-mail que recebe os alertas de ganho/perda/holding/recompra desta
  // posição, definido na criação (default: e-mail de login do usuário).
  notifyEmail: text("notify_email"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("idx_portfolio_positions_ticker").on(t.ticker),
  index("idx_portfolio_positions_user_id").on(t.userId),
]);

export type PortfolioPosition = typeof portfolioPositionsTable.$inferSelect;

export const portfolioPurchasesTable = pgTable("portfolio_purchases", {
  id: serial("id").primaryKey(),
  positionId: integer("position_id")
    .notNull()
    .references(() => portfolioPositionsTable.id, { onDelete: "cascade" }),
  purchaseDate: text("purchase_date").notNull(),
  amount: money("amount").notNull(),
  purchasePrice: money("purchase_price"),
  priceManuallyEdited: boolean("price_manually_edited").notNull().default(false),
  saleDate: text("sale_date"),
  salePrice: money("sale_price"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("idx_portfolio_purchases_position_id").on(t.positionId),
]);

export type PortfolioPurchase = typeof portfolioPurchasesTable.$inferSelect;

export const portfolioAlertFiringsTable = pgTable("portfolio_alert_firings", {
  id: serial("id").primaryKey(),
  alertKey: text("alert_key").notNull().unique(),
  firedAt: timestamp("fired_at").defaultNow().notNull(),
  // Disparo que SABEMOS ter sido indevido, marcado em vez de apagado.
  //
  // A varredura de 03/10/2026 achou 98 disparos falsos em 204: 69 alertas de
  // ganho por divisão por zero (avg_cost zerado numa posição encerrada, ver o
  // cabeçalho de portfolio-alerts.ts) e 29 marcos de holding sobre lote já
  // vendido. As linhas ficam: elas são a evidência de que o defeito existiu e
  // por quanto tempo. Estas duas colunas permitem excluí-las de qualquer
  // contagem futura sem destruir o histórico.
  //
  // Não têm efeito nenhum sobre o disparo. A dedupe passou a usar chaves `v2`,
  // que não colidem com as antigas -- marcar ou não marcar uma linha v1 não
  // libera nem bloqueia nada.
  invalidatedAt: timestamp("invalidated_at"),
  // Por que o disparo era inválido. Vocabulário fechado:
  //   'custo_medio_zerado' -- avg_cost = 0 numa posição encerrada: a conta
  //                           ((price - 0) / 0) * 100 dava Infinity, que passa
  //                           em todos os limiares de uma vez
  //   'lote_vendido'       -- marco de tempo de posse sobre lote já vendido
  invalidationReason: text("invalidation_reason"),
}, (t) => [
  index("idx_portfolio_alert_firings_key").on(t.alertKey),
]);

export type PortfolioAlertFiring = typeof portfolioAlertFiringsTable.$inferSelect;

export const watchlistTable = pgTable("watchlist", {
  id: serial("id").primaryKey(),
  ticker: text("ticker").notNull(),
  notes: text("notes"),
  // Dono do item -- nullable pra permitir o ALTER TABLE em cima de linhas
  // existentes; o backfill de migração preenche as linhas antigas com o
  // usuário seed (ver ensure-schema.ts).
  userId: integer("user_id").references(() => usersTable.id, { onDelete: "cascade" }),
  addedAt: timestamp("added_at").defaultNow().notNull(),
}, (t) => [
  index("idx_watchlist_user_id").on(t.userId),
  // Antes era unique(ticker) sozinho -- agora cada usuário pode ter o mesmo
  // ticker na própria watchlist, só não duplicado para ELE.
  unique("uq_watchlist_user_ticker").on(t.userId, t.ticker),
]);
export type WatchlistItem = typeof watchlistTable.$inferSelect;

export const tradeJournalTable = pgTable("trade_journal", {
  id: serial("id").primaryKey(),
  ticker: text("ticker").notNull(),
  entryDate: text("entry_date").notNull(),
  entryPrice: money("entry_price"),
  stopLoss: money("stop_loss"),
  targetPrice: money("target_price"),
  thesis: text("thesis"),
  emotionalState: text("emotional_state").notNull().default("neutral"),
  exitDate: text("exit_date"),
  exitPrice: money("exit_price"),
  result: text("result"),
  notes: text("notes"),
  // Dono da anotação -- nullable pra permitir o ALTER TABLE em cima de linhas
  // existentes; o backfill de migração preenche as linhas antigas com o
  // usuário seed (ver ensure-schema.ts).
  userId: integer("user_id").references(() => usersTable.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("idx_trade_journal_user_id").on(t.userId),
]);
export type TradeJournalEntry = typeof tradeJournalTable.$inferSelect;

// Picos intraday de volume/preço (candles de 1min) detectados pelo poller de
// background (alert-checker.ts, a cada 5min) via agent/get_intraday_spikes.py
// -- persistido pra sobreviver entre polls e aparecer no card "Alertas de
// Mercado" mesmo se o usuário não estiver com a página aberta no minuto exato
// do spike. Sem userId: é sinal de mercado (mesmos tickers monitorados pra
// todo mundo), não uma preferência por usuário.
export const intradaySpikesTable = pgTable("intraday_spikes", {
  id: serial("id").primaryKey(),
  ticker: text("ticker").notNull(),
  kind: text("kind").notNull(), // 'volume' | 'price'
  severity: text("severity").notNull(), // 'info' | 'atencao' | 'critico'
  title: text("title").notNull(),
  detail: text("detail").notNull(),
  value: money("value"),
  firedAt: timestamp("fired_at").defaultNow().notNull(),
}, (t) => [
  index("idx_intraday_spikes_ticker").on(t.ticker),
  index("idx_intraday_spikes_fired_at").on(t.firedAt),
]);
export type IntradaySpike = typeof intradaySpikesTable.$inferSelect;

// Dedup de e-mails do alerta de "repique" (dead-cat bounce / possível
// realização de lucro, ver market_alerts.py::check_dead_cat_bounce),
// disparado em background por alert-checker.ts via agent/get_bounce_alerts.py.
// Diferente de intraday_spikes (candle de 1min, sem e-mail, cooldown de 15min
// só pro card): esse sinal é baseado em fechamento diário (hoje vs. mesmo dia
// da semana passada), então uma chave por (ticker, direção, dia BRT) evita
// reenviar e-mail a cada poll de 5min enquanto o preço intradiário oscila em
// torno do limiar dentro do mesmo pregão. Mesmo padrão de dedup por chave
// única de portfolio_alert_firings -- sem propósito de exibição, só idempotência.
export const bounceAlertFiringsTable = pgTable("bounce_alert_firings", {
  id: serial("id").primaryKey(),
  alertKey: text("alert_key").notNull().unique(),
  firedAt: timestamp("fired_at").defaultNow().notNull(),
}, (t) => [
  index("idx_bounce_alert_firings_key").on(t.alertKey),
]);
export type BounceAlertFiring = typeof bounceAlertFiringsTable.$inferSelect;

// Dedup de e-mails do alerta de "setup de squeeze" (risco de short squeeze +
// reversão técnica, ver tools.py::check_squeeze_setup), disparado em
// background por alert-checker.ts via agent/get_squeeze_alerts.py -- dois
// níveis: "near" (falta só 1-2 dos 4 requisitos, avisa o que falta) e
// "confirmed" (squeeze_setup_detected=true). Chave por (ticker, tier, dia
// BRT): evita reenviar e-mail a cada poll de 5min enquanto o nível não
// muda, mas dispara de novo assim que "near" vira "confirmed" (chave
// diferente) mesmo no mesmo dia. Mesmo padrão de bounce_alert_firings --
// sem propósito de exibição, só idempotência.
export const squeezeAlertFiringsTable = pgTable("squeeze_alert_firings", {
  id: serial("id").primaryKey(),
  alertKey: text("alert_key").notNull().unique(),
  firedAt: timestamp("fired_at").defaultNow().notNull(),
}, (t) => [
  index("idx_squeeze_alert_firings_key").on(t.alertKey),
]);
export type SqueezeAlertFiring = typeof squeezeAlertFiringsTable.$inferSelect;

// Itens de um plano de saída de carteira: cada linha é "vender TICKER até
// targetDate, motivo X", opcionalmente amarrado a um evento (earnings) que
// justifica o prazo. Gerado manualmente (por análise no chat) ou por uma
// futura rotina do agente -- não é recálculo automático de nível de preço,
// é o registro do plano combinado com o usuário, que a UI cruza com a data
// de hoje pra sinalizar "vencido"/"prazo perto".
export const exitPlanItemsTable = pgTable("exit_plan_items", {
  id: serial("id").primaryKey(),
  ticker: text("ticker").notNull(),
  phase: integer("phase").notNull(),
  phaseLabel: text("phase_label").notNull(),
  targetDate: text("target_date").notNull(),
  action: text("action").notNull(),
  rationale: text("rationale").notNull(),
  eventDate: text("event_date"),
  status: text("status").notNull().default("pending"),
  soldAt: text("sold_at"),
  soldPrice: money("sold_price"),
  userId: integer("user_id").references(() => usersTable.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => [
  index("idx_exit_plan_items_user_id").on(t.userId),
  index("idx_exit_plan_items_ticker").on(t.ticker),
]);
export type ExitPlanItem = typeof exitPlanItemsTable.$inferSelect;

// Parâmetros de risco (vol/beta) usados no Painel de Cenários -- seed manual
// na migração 0022 só como valor inicial; recalculado automaticamente todo
// dia por scenario-params-checker.ts a partir do histórico OHLCV real
// (desvio-padrão dos log-retornos × √252 pra vol, regressão contra um índice
// setorial pra beta -- ver get_scenario_params.py). Global (não por usuário)
// -- vol/beta de um ticker é a mesma pra todo mundo que o possui, diferente
// de portfolio_positions.
export const scenarioParamsTable = pgTable("scenario_params", {
  ticker: text("ticker").primaryKey(),
  volAnnual: money("vol_annual").notNull(),
  betaSector: money("beta_sector").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
export type ScenarioParams = typeof scenarioParamsTable.$inferSelect;

// Momentum recente do benchmark setorial (SMH), recalculado 1x por dia junto
// com scenario_params (mesmo histórico já baixado por get_scenario_params.py,
// sem chamada de rede extra) -- retorno anualizado dos últimos `lookback_days`
// pregões. Alimenta a SUGESTÃO (não trava, o usuário sempre pode sobrescrever)
// do slider "Movimento do setor até a data-alvo" em /cenarios: sugestão =
// momentum_annual_pct × (dias até a data-alvo / 365) -- como os dias restantes
// são recalculados a cada render, a sugestão encolhe sozinha conforme a
// data-alvo se aproxima, sem precisar recalcular nada aqui além de 1x/dia.
// Global (não por usuário) -- 1 linha só, chave é o benchmark.
export const sectorMomentumTable = pgTable("sector_momentum", {
  benchmark: text("benchmark").primaryKey(), // ex.: "SMH"
  momentumAnnualPct: money("momentum_annual_pct").notNull(),
  lookbackDays: integer("lookback_days").notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
export type SectorMomentum = typeof sectorMomentumTable.$inferSelect;

// Config do alerta por e-mail do Painel de Cenários -- uma linha por usuário
// (não uma lista de múltiplos alertas, ao contrário de `alerts`, porque o
// painel só tem UMA data-alvo por vez). O checker em background
// (lib/scenario-alert-checker.ts) roda o mesmo cálculo de
// @workspace/scenario-math contra esta data-alvo/threshold (usando
// sectorMovePct abaixo como premissa de movimento do setor), e dispara
// e-mail quando a probabilidade de empatar cai abaixo do limiar -- com
// cooldown via lastFiredAt pra não reenviar a cada ciclo enquanto a
// condição persiste.
export const scenarioAlertSettingsTable = pgTable("scenario_alert_settings", {
  userId: integer("user_id").primaryKey().references(() => usersTable.id, { onDelete: "cascade" }),
  dataAlvo: text("data_alvo").notNull(), // YYYY-MM-DD
  thresholdPct: money("threshold_pct").notNull().default(50), // dispara quando pEmpate*100 < thresholdPct
  enabled: boolean("enabled").notNull().default(true),
  notifyEmail: text("notify_email"),
  lastFiredAt: timestamp("last_fired_at"),
  // Premissa "movimento do setor até a data-alvo" (mesmo campo do slider do
  // Painel de Cenários) recalculada 1x/dia pelo scenario-params-checker.ts a
  // partir do momentum real do benchmark (SMH), extrapolado pros dias
  // restantes até dataAlvo -- substitui o "setor parado" fixo que o checker
  // em background usava antes por não ter acesso ao slider (que só existia
  // como estado da sessão do navegador, nunca persistido). null até a
  // primeira execução do job para este usuário (settings recém-criada).
  sectorMovePct: money("sector_move_pct"),
  sectorMoveUpdatedAt: timestamp("sector_move_updated_at"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export type ScenarioAlertSettings = typeof scenarioAlertSettingsTable.$inferSelect;

// Snapshot diário da leitura do Painel de Cenários (uma linha por usuário por
// dia, upsert idempotente) -- gerado pelo mesmo checker em background que já
// roda de hora em hora (lib/scenario-alert-checker.ts), usando o cenário
// neutro contra a data-alvo configurada em scenario_alert_settings. Alimenta
// o termômetro de confirmação na tela /cenarios: cada snapshot registra a
// pEmpate do dia (calculada com preço de mercado real daquele dia), o que dá
// o histórico "quantos dias, desde que comecei a acompanhar, a chance de
// empatar ficou acima do limiar".
export const scenarioSnapshotsTable = pgTable("scenario_snapshots", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  snapshotDate: text("snapshot_date").notNull(), // YYYY-MM-DD, data real do snapshot
  dataAlvo: text("data_alvo").notNull(), // data-alvo vigente no momento do snapshot
  diasRestantes: integer("dias_restantes").notNull(),
  pEmpate: money("p_empate").notNull(), // 0-1
  valorTotalHoje: money("valor_total_hoje").notNull(),
  custoTotal: money("custo_total").notNull(),
  p05: money("p05").notNull(),
  p50: money("p50").notNull(),
  p95: money("p95").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("idx_scenario_snapshots_user_id").on(t.userId),
  unique("uq_scenario_snapshots_user_date").on(t.userId, t.snapshotDate),
]);
export type ScenarioSnapshot = typeof scenarioSnapshotsTable.$inferSelect;

// Resultado final de um ciclo de acompanhamento (uma linha por data-alvo já
// vencida, uma vez resolvida nunca muda -- histórico de acurácia do modelo).
// `bateu` = valorFinal >= custoTotal, ou seja, a carteira realmente empatou
// (ou superou) o custo total até a data-alvo, o mesmo evento que pEmpate
// estimava a probabilidade de acontecer.
export const scenarioResolutionsTable = pgTable("scenario_resolutions", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  dataAlvo: text("data_alvo").notNull(),
  valorFinal: money("valor_final").notNull(),
  custoTotal: money("custo_total").notNull(),
  pEmpateFinal: money("p_empate_final").notNull(), // última pEmpate estimada antes da resolução
  bateu: boolean("bateu").notNull(),
  resolvedAt: timestamp("resolved_at").defaultNow().notNull(),
}, (t) => [
  index("idx_scenario_resolutions_user_id").on(t.userId),
  unique("uq_scenario_resolutions_user_alvo").on(t.userId, t.dataAlvo),
]);
export type ScenarioResolution = typeof scenarioResolutionsTable.$inferSelect;

// Estudo de Entrada e Saída: acompanhamento de entrada/saída por ticker
// isolado -- "qual a chance da SMCI bater US$45 até 30 dias?" -- diferente
// do Painel de Cenários (carteira inteira, premissa de movimento de setor),
// aqui é 1 ticker + preço-alvo informado pelo usuário + passeio aleatório
// sem viés (drift zero -- ver entry_exit_study.py). 3 alertas de preço são
// criados junto (mesmo sistema de `alerts`, reaproveita o checker que já
// roda, não duplica monitoramento intraday):
//   - exitAlertId: condition="above" no preço-alvo -- avisa na saída/alta.
//   - entryAvgLowAlertId: condition="below" na MÉDIA das mínimas diárias dos
//     últimos 6 meses -- sinal de entrada mais frequente/conservador.
//   - entryMinLowAlertId: condition="below" na MENOR mínima dos últimos 12
//     meses (sempre ≤ a de 6 meses, já que a janela de 1 ano contém a de 6
//     meses) -- sinal de entrada mais raro/extremo.
export const entryExitStudyTargetsTable = pgTable("entry_exit_study_targets", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull().references(() => usersTable.id, { onDelete: "cascade" }),
  ticker: text("ticker").notNull(),
  targetPrice: money("target_price").notNull(),
  targetDate: text("target_date").notNull(), // YYYY-MM-DD
  exitAlertId: integer("exit_alert_id").references(() => alertsTable.id, { onDelete: "set null" }),
  entryAvgLowAlertId: integer("entry_avg_low_alert_id").references(() => alertsTable.id, { onDelete: "set null" }),
  entryMinLowAlertId: integer("entry_min_low_alert_id").references(() => alertsTable.id, { onDelete: "set null" }),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("idx_entry_exit_study_targets_user_id").on(t.userId),
]);
export type EntryExitStudyTarget = typeof entryExitStudyTargetsTable.$inferSelect;

// Snapshot diário de UM estudo (uma linha por target por dia, upsert
// idempotente -- mesmo padrão de scenario_snapshots). low/avg de 1 ano e 6
// meses vêm do histórico OHLCV real (referência de suporte/entrada);
// vol_annual/beta_sector reaproveitam scenario_params quando disponível, sem
// recalcular do zero.
export const entryExitStudyHistoryTable = pgTable("entry_exit_study_history", {
  id: serial("id").primaryKey(),
  targetId: integer("target_id").notNull().references(() => entryExitStudyTargetsTable.id, { onDelete: "cascade" }),
  calcDate: text("calc_date").notNull(), // YYYY-MM-DD
  currentPrice: money("current_price").notNull(),
  avgLow1y: money("avg_low_1y"),
  minLow1y: money("min_low_1y"),
  avgLow6m: money("avg_low_6m"),
  minLow6m: money("min_low_6m"),
  // Nível de entrada projetado pela vol do próprio papel (não histórico
  // "cru"): preço em que há ENTRY_PULLBACK_PROB de chance de o papel estar
  // em ENTRY_PULLBACK_DAYS, assumindo drift zero -- mesma matemática de
  // probReachTarget, só invertida (Phi^-1 em vez de Phi). Motivado por
  // papéis que subiram muito no último ano (ex.: INTC, SMCI ago/2026): a
  // mínima de 12 meses fica tão longe do preço atual que o alerta baseado
  // nela nunca dispara -- este nível se adapta à vol atual em vez de olhar
  // pra um piso histórico que pode nunca mais se repetir. Ver
  // agent/entry_exit_study.py::_entry_pullback_price. null quando volAnnual
  // não pôde ser calculado.
  entryPullbackPrice: money("entry_pullback_price"),
  volAnnual: money("vol_annual"),
  betaSector: money("beta_sector"),
  probReachTarget: money("prob_reach_target"), // 0-1
  // Probabilidade ALTERNATIVA com drift de momentum -- premissa explícita
  // "se a tendência dos últimos 90 pregões do benchmark continuar" (beta ×
  // momentum extrapolado pro horizonte, mesma matemática do cenário central
  // do Painel de Cenários). Nunca substitui probReachTarget: os dois são
  // exibidos lado a lado, o neutro como principal. null quando o benchmark
  // não tem histórico suficiente ou o beta do ticker falhou.
  probReachTargetMomentum: money("prob_reach_target_momentum"), // 0-1
  momentumAnnualPct: money("momentum_annual_pct"), // premissa usada, % a.a.
  // Data do próximo balanço no dia do cálculo (YYYY-MM-DD) -- persistida por
  // snapshot porque muda com o tempo (a empresa anuncia/ajusta a data) e a
  // tela destaca "earnings em Xd" quando cai perto ou dentro da janela do
  // estudo. null quando o Yahoo não informa.
  earningsDate: text("earnings_date"),
  // Manchetes do dia do cálculo (título/resumo/fonte/url/tickers relacionados
  // -- mesma forma que entry_exit_study.py já devolve em StudyResult.news),
  // persistidas pra não sumir depois que o toast de criação fecha. Só
  // informativo, não entra no cálculo de probReachTarget -- mesma limitação
  // documentada em scenario-math.ts sobre não dar pra quantificar sentimento
  // de notícia de forma confiável.
  news: jsonb("news").$type<Array<{
    title?: string;
    published?: string | null;
    summary?: string | null;
    source?: string | null;
    url?: string | null;
    relatedTickers?: string[] | null;
  }>>(),
  // Leitura do tom agregado das manchetes do dia, feita pelo LLM barato no
  // checker diário (agent/entry_exit_sentiment.py) -- "positivo" | "neutro" |
  // "negativo" + uma frase de justificativa. Rótulo INFORMATIVO: não entra no
  // cálculo de probReachTarget (quantificar sentimento de forma confiável é
  // problema em aberto; misturar exigiria validação que não temos). null nos
  // snapshots da rota POST (só o checker paga a chamada de LLM) e quando a
  // análise falha.
  newsSentiment: text("news_sentiment"),
  newsSentimentReason: text("news_sentiment_reason"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => [
  index("idx_entry_exit_study_history_target_id").on(t.targetId),
  unique("uq_entry_exit_study_history_target_date").on(t.targetId, t.calcDate),
]);
export type EntryExitStudyHistory = typeof entryExitStudyHistoryTable.$inferSelect;

// Resultado final de UM estudo já vencido -- mesmo padrão de
// scenario_resolutions (uma vez resolvida, nunca muda). O checker
// (entry-exit-study-checker.ts) roda o cálculo do dia ANTES de desativar um
// estudo com data-alvo vencida, pra capturar o preço final de verdade em vez
// de só apagar o rastro -- é o que dá pra medir, com o tempo, se a
// probabilidade calculada é confiável.
export const entryExitStudyResolutionsTable = pgTable("entry_exit_study_resolutions", {
  id: serial("id").primaryKey(),
  targetId: integer("target_id").notNull().references(() => entryExitStudyTargetsTable.id, { onDelete: "cascade" }),
  ticker: text("ticker").notNull(),
  targetPrice: money("target_price").notNull(),
  targetDate: text("target_date").notNull(),
  finalPrice: money("final_price").notNull(),
  bateu: boolean("bateu").notNull(), // finalPrice >= targetPrice
  probFinal: money("prob_final"), // última probReachTarget conhecida no dia da resolução
  resolvedAt: timestamp("resolved_at").defaultNow().notNull(),
}, (t) => [
  index("idx_entry_exit_study_resolutions_target_id").on(t.targetId),
  unique("uq_entry_exit_study_resolutions_target").on(t.targetId),
]);
export type EntryExitStudyResolution = typeof entryExitStudyResolutionsTable.$inferSelect;

/**
 * Série diária de IV ATM por ticker.
 *
 * Existe porque o gate de IV do relatório precisa saber se a IV de hoje é
 * anormal PARA AQUELE PAPEL -- SMCI vive perto de 95% e NVDA quase nunca passa
 * de 45%, então um corte único não discrimina. A medida certa é IV Rank /
 * Percentile contra o próprio histórico do ticker.
 *
 * O yfinance só entrega a cadeia de opções AO VIVO: não há série histórica de
 * IV para consultar nem como preencher retroativamente. A única forma de ter
 * rank é começar a gravar. Até acumular ~60 pregões, o gate segue no proxy de
 * volatilidade realizada (atm_iv_pct >= 32 x atr_pct, ver report_validator.py).
 *
 * Uma linha por ticker por dia -- a chave única evita duplicar quando mais de
 * uma run roda no mesmo dia (acontece: em 31/07 saíram três).
 */
export const ivHistoryTable = pgTable("iv_history", {
  id: serial("id").primaryKey(),
  ticker: text("ticker").notNull(),
  date: text("date").notNull(), // YYYY-MM-DD, dia BRT da run
  atmIvPct: money("atm_iv_pct").notNull(),
  atrPct: money("atr_pct"),
  recordedAt: timestamp("recorded_at").defaultNow().notNull(),
}, (t) => [
  uniqueIndex("idx_iv_history_ticker_date").on(t.ticker, t.date),
  index("idx_iv_history_ticker").on(t.ticker),
]);
export type IvHistoryRow = typeof ivHistoryTable.$inferSelect;

/**
 * Trava e cadência do ciclo de checkers disparado por request
 * (routes/checkers.ts). Linha ÚNICA, id=1.
 *
 * Está declarada aqui, e não só no ensure-schema.ts, por um motivo que custou
 * um susto: em 05/08 o painel Publishing do Replit propôs
 *
 *     ALTER TABLE "checker_lease" DROP COLUMN "owner_token";
 *     ALTER TABLE "checker_lease" DROP COLUMN "last_cycle_at";
 *
 * porque a tabela tinha sido criada só por SQL cru em runtime. O `db push`
 * compara o banco com ESTE arquivo: o que existe lá e não existe aqui é
 * candidato a ser apagado. Toda tabela do ensure-schema precisa de uma
 * declaração correspondente aqui -- era a única que não tinha.
 *
 * As duas colunas que ele queria apagar não são acessórias: `owner_token` é o
 * que impede uma instância de soltar a trava de outra depois da expiração, e
 * `last_cycle_at` é o que alimenta o vigia (lib/checker-watchdog.ts).
 */
export const checkerLeaseTable = pgTable("checker_lease", {
  id: integer("id").primaryKey(),
  lockedUntil: timestamp("locked_until", { withTimezone: true }).notNull(),
  cadence: jsonb("cadence").notNull().default({}),
  ownerToken: text("owner_token"),
  lastCycleAt: timestamp("last_cycle_at", { withTimezone: true }),
});
export type CheckerLease = typeof checkerLeaseTable.$inferSelect;

/**
 * Retrato diário do risco macro setorial (IA/semis) — uma linha por pregão,
 * upsert por `snapshotDate`. Alimentada por agent/macro_risk_snapshot.py e lida
 * pela seção de risco macro em /macro.
 *
 * Declarada aqui, e não só no ensure-schema.ts, pelo motivo documentado logo
 * acima em checkerLeaseTable: o `db push` compara o banco com ESTE arquivo, e
 * tabela criada só por SQL cru em runtime vira candidata a DROP.
 *
 * `aggregateScore` é NULLABLE de propósito. Abaixo da cobertura mínima não há
 * score, e gravar 0 diria "sem risco" sobre um dia que o sistema não conseguiu
 * medir — o oposto do que aconteceu. A coluna nullable é o que força quem lê a
 * tratar o caso em vez de somar um zero falso.
 */
export const macroRiskSnapshotsTable = pgTable("macro_risk_snapshots", {
  id: serial("id").primaryKey(),
  // YYYY-MM-DD como texto, mesmo padrão de earnings_date: o retrato é do
  // PREGÃO, e converter para timestamp arrastaria fuso para uma data que não
  // tem hora.
  snapshotDate: text("snapshot_date").notNull().unique(),
  evaluatedAt: timestamp("evaluated_at", { withTimezone: true }).notNull().defaultNow(),
  aggregateScore: integer("aggregate_score"),
  coveragePct: integer("coverage_pct").notNull().default(0),
  activeFlags: jsonb("active_flags").$type<string[]>().notNull().default([]),
  // nome da fonte -> motivo. Degradação anunciada, mesma convenção do Radar.
  degradedSources: jsonb("degraded_sources").$type<Record<string, string>>().notNull().default({}),
  // Payload completo do evaluate(): os seis sinais com severidade e detalhes.
  // Guardado inteiro porque os thresholds vão mudar, e revisar um threshold
  // sem os dados brutos do dia é adivinhação.
  raw: jsonb("raw").$type<Record<string, unknown>>().notNull().default({}),
});
export type MacroRiskSnapshot = typeof macroRiskSnapshotsTable.$inferSelect;
