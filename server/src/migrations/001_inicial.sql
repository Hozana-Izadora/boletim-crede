-- Estrutura inicial do Boletim de Tráfego

CREATE TABLE usuarios (
  id         uuid PRIMARY KEY,
  nome       text NOT NULL,
  nome_norm  text NOT NULL UNIQUE,          -- minúsculas, sem acentos: identifica o motorista
  pin_hash   text NOT NULL,
  criado_em  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessoes (
  token_hash  text PRIMARY KEY,
  usuario_id  uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  criado_em   timestamptz NOT NULL DEFAULT now(),
  ultimo_uso  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessoes_usuario ON sessoes (usuario_id);

-- Colunas comuns de sincronização:
--   atualizado_em   relógio do celular (quem editou por último vence)
--   sincronizado_em relógio do servidor (o que mudou desde a última sincronização)
--   excluido        exclusão marcada, para chegar aos outros aparelhos

CREATE TABLE veiculos (
  usuario_id      uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  id              text NOT NULL,
  apelido         text,
  tipo            text,
  modelo          text,
  placa           text,
  ativo           boolean NOT NULL DEFAULT true,
  criado_em       timestamptz,
  atualizado_em   timestamptz NOT NULL,
  sincronizado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  excluido        boolean NOT NULL DEFAULT false,
  PRIMARY KEY (usuario_id, id)
);

CREATE TABLE viagens (
  usuario_id      uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  id              text NOT NULL,
  veiculo_id      text,
  agenda_id       text,
  data            date,
  hora_saida      text,
  km_saida        double precision,
  local_saida     text,
  destino         text,
  km_chegada      double precision,
  hora_chegada    text,
  atualizado_em   timestamptz NOT NULL,
  sincronizado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  excluido        boolean NOT NULL DEFAULT false,
  PRIMARY KEY (usuario_id, id)
);

CREATE TABLE abastecimentos (
  usuario_id      uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  id              text NOT NULL,
  veiculo_id      text,
  data            date,
  km              double precision,
  litros          double precision,
  atualizado_em   timestamptz NOT NULL,
  sincronizado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  excluido        boolean NOT NULL DEFAULT false,
  PRIMARY KEY (usuario_id, id)
);

CREATE TABLE oleo (
  usuario_id      uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  id              text NOT NULL,
  veiculo_id      text,
  data            date,
  km              double precision,
  atualizado_em   timestamptz NOT NULL,
  sincronizado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  excluido        boolean NOT NULL DEFAULT false,
  PRIMARY KEY (usuario_id, id)
);

-- Verso da folha: um por mês + veículo (id = "AAAA-MM|veiculoId")
CREATE TABLE boletins (
  usuario_id      uuid NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  id              text NOT NULL,
  mes             text,
  veiculo_id      text,
  itens           jsonb,
  observacoes     text,
  autorizado_por  text,
  atualizado_em   timestamptz NOT NULL,
  sincronizado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  excluido        boolean NOT NULL DEFAULT false,
  PRIMARY KEY (usuario_id, id)
);

-- Agenda compartilhada: qualquer usuário cria e edita
CREATE TABLE agenda (
  id              text PRIMARY KEY,
  data            date,
  motorista_id    uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  motorista_nome  text,
  local_saida     text,
  destino         text,
  hora_saida      text,
  hora_chegada    text,
  observacao      text,
  criado_por      uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  atualizado_por  uuid REFERENCES usuarios(id) ON DELETE SET NULL,
  atualizado_em   timestamptz NOT NULL,
  sincronizado_em timestamptz NOT NULL DEFAULT clock_timestamp(),
  excluido        boolean NOT NULL DEFAULT false
);

CREATE INDEX veiculos_sync       ON veiculos (usuario_id, sincronizado_em);
CREATE INDEX viagens_sync        ON viagens (usuario_id, sincronizado_em);
CREATE INDEX abastecimentos_sync ON abastecimentos (usuario_id, sincronizado_em);
CREATE INDEX oleo_sync           ON oleo (usuario_id, sincronizado_em);
CREATE INDEX boletins_sync       ON boletins (usuario_id, sincronizado_em);
CREATE INDEX agenda_sync         ON agenda (sincronizado_em);
CREATE INDEX agenda_data         ON agenda (data);
