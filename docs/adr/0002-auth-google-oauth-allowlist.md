# Login com Better Auth + Google OAuth e allowlist de e-mails

O Atlas tem um chat que gasta tokens pagos, então ninguém entra sem ser convidado: o login é Google OAuth via Better Auth, e só passa quem está na allowlist (`AUTH_ALLOWED_EMAILS`, vinda do Secret Manager). Google OAuth não exige mais nenhuma conta, porque o projeto GCP já existe; a tela de consentimento é *External* e publicada *In production* com os escopos básicos (`email`, `profile`), que não passam por verificação do Google, de modo que a allowlist do app é a única fonte de verdade.

## Considered Options

- Magic link: exige um serviço de e-mail (Resend ou similar), uma conta e um ponto de falha a mais. Volta se algum convidado não tiver conta Google; o Better Auth suporta os dois.
- Cadastro aberto: qualquer pessoa poderia gastar o orçamento de LLM.
- Consentimento em modo *Testing* com "test users": seria uma segunda allowlist, mantida em outro lugar.

## Consequences

- No Marco 3, com 3 a 5 convidados, a allowlist sai da variável e vira tabela no Postgres com tela de admin.
