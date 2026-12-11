# Diário de Obra — CAPE

Aplicativo web para preenchimento do **diário de obra simplificado (Modelo A)** em campo,
pelo celular ou pelo computador, com histórico por obra e folha pronta para impressão em PDF
no layout da CAPE Engenharia.

Construído sobre a Resolução CONFEA nº 1.024/2009 (Livro de Ordem): o formulário cobre os
registros que o art. 4º, §1º exige — identificação da obra, do responsável técnico e da ART,
orientações técnicas, ocorrências, acidentes, interrupções e seus motivos — datados e assinados.

**Stack:** Next.js 15 (App Router) · React 19 · TypeScript · Supabase (Postgres + Auth) · deploy na Vercel.

---

## O que o app faz

- **Obras** — cadastro único do cabeçalho (obra, endereço, contratante, executante, RT, CREA, ART, prazo).
- **Equipe por obra** — o gestor inclui funcionários pelo e-mail; cada um lança na obra em que foi incluído.
- **Diário do dia** — clima por período, horas paradas, efetivo por função com contador, serviços,
  materiais recebidos, ocorrências, registro fotográfico e assinaturas.
- **Preenchimento rápido** — data de hoje, numeração da folha e efetivo do último dia vêm pré-preenchidos.
- **Folha para impressão** — layout CAPE, sempre em fundo branco, mesmo se o aparelho estiver no tema escuro.
- **Um diário por obra por dia** — restrição no banco, para o histórico não duplicar.
- **Foto preparada no aparelho** — a imagem é reduzida e recodificada antes de sair do
  celular, o que corta de 10 a 30 vezes os bytes guardados sem perder o detalhe da perícia.

---

## 1. Criar o projeto no Supabase

1. Entre em [supabase.com](https://supabase.com) e crie um projeto (a região `South America (São Paulo)` dá menos latência no Brasil).
2. Abra **SQL Editor → New query**, cole o conteúdo de [`supabase/schema.sql`](supabase/schema.sql) e execute.
   Isso cria as tabelas `perfis`, `obras`, `obra_membros` e `diarios`, as políticas de RLS
   e as funções `criar_obra` e `adicionar_membro`.
3. Em **Project Settings → API**, copie:
   - `Project URL` → `NEXT_PUBLIC_SUPABASE_URL`
   - `anon public` → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
4. Em **Authentication → Providers → Email**, deixe `Email` habilitado.
   Para simplificar o cadastro dos funcionários, desligue `Confirm email`
   (senão cada um precisa confirmar o e-mail antes do primeiro acesso).

> As duas chaves acima são públicas por natureza — quem protege os dados é a RLS, não a chave.
> Nunca coloque a `service_role` no projeto.

> **Já tem o app no ar?** Rode o `schema.sql` de novo. Ele é feito para ser reexecutado:
> cria o que falta, recalcula os resumos dos diários já lançados e não apaga nada.
> Sem isso o histórico continua funcionando, mas pelo caminho antigo, mais lento.

## 2. Rodar localmente

```bash
npm install
cp .env.example .env.local     # preencha com as duas chaves do passo 1
npm run dev                    # http://localhost:3000
```

## 3. Subir para o GitHub

```bash
git init
git add .
git commit -m "Diário de obra CAPE — versão inicial"
git branch -M main
git remote add origin git@github.com:SEU-USUARIO/diario-obra-cape.git
git push -u origin main
```

## 4. Publicar na Vercel

1. [vercel.com](https://vercel.com) → **Add New → Project** → importe o repositório.
2. Framework: **Next.js** (detectado sozinho). Build e output: deixe o padrão.
3. Em **Environment Variables**, adicione as duas variáveis do passo 1
   (marque Production, Preview e Development).
4. **Deploy**. Cada `git push` na `main` publica sozinho.
5. Depois do primeiro deploy, volte ao Supabase em **Authentication → URL Configuration**
   e coloque o domínio da Vercel em `Site URL` e em `Redirect URLs`.

---

## Primeiro uso

1. Acesse o app publicado e clique em **Criar uma conta** — a primeira conta é a sua.
2. Vá em **Obras**, cadastre a obra e preencha o cabeçalho.
3. Peça ao funcionário para criar a conta dele no mesmo endereço.
4. Na página da obra, no bloco **Quem lança nesta obra**, adicione o e-mail dele como `Campo`.
5. No celular, abra o app e use "Adicionar à tela de início" — ele abre em tela cheia, como aplicativo.

### Papéis

| Papel | Pode |
|---|---|
| `gestor` | editar a obra, incluir e remover pessoas, excluir a obra e qualquer diário |
| `campo`  | lançar, editar e imprimir os diários da obra; excluir apenas os que lançou |

Quem cria a obra vira `gestor` dela automaticamente.

### Redefinir a senha de alguém

No **SQL Editor** do painel:

```sql
select public.resetar_senha('fulano@cape.eng.br', '123456');
```

A pessoa passa a entrar com a senha provisória, as sessões abertas dela são encerradas
e, no próximo acesso, o app só libera a tela **Crie uma senha nova**. A nova senha precisa
ter pelo menos 8 caracteres e ser diferente da provisória. A função não fica disponível
pelo app, só pelo painel.

### "Esqueci a senha"

Na tela de login, **Esqueci a senha** envia um link para o e-mail da pessoa. O link abre uma
tela com o botão **Continuar**; só no clique o app faz o login e leva para **Crie uma senha nova**.
O botão existe porque filtros de e-mail (antivírus, Safe Links do Microsoft 365) abrem os links
sozinhos e gastariam o link de uso único antes da pessoa. Ao gravar a senha nova, as sessões
abertas em outros aparelhos são encerradas.

Para funcionar, ajuste quatro coisas no painel do Supabase:

1. **Authentication → URL Configuration**
   - `Site URL`: o endereço do app publicado (ex.: `https://diario-de-obra.vercel.app`).
   - `Redirect URLs`: adicione `https://SEU-APP/auth/confirmar**` e
     `http://localhost:3000/auth/confirmar**`. Use o endereço exato do app, nunca um curinga
     como `https://*.vercel.app/**`.
2. **Authentication → Emails → Templates → Reset Password**: troque o link do modelo por
   ```html
   <h2>Redefinir senha — Diário de Obra CAPE</h2>
   <p>Recebemos um pedido para criar uma senha nova para a sua conta.</p>
   <p><a href="{{ .SiteURL }}/auth/confirmar?token_hash={{ .TokenHash }}&type=recovery&next=/trocar-senha">Criar senha nova</a></p>
   <p>Se não foi você, ignore este e-mail: a senha atual continua valendo.</p>
   ```
   Com esse formato o link funciona mesmo que a pessoa peça no computador e abra o e-mail no
   celular. O modelo padrão também funciona, mas só no mesmo navegador em que o pedido foi feito.
3. **Authentication → Emails → SMTP Settings**: configure um servidor de e-mail próprio
   (a caixa da CAPE ou um serviço como Resend ou Brevo). O envio embutido do Supabase só entrega
   para os e-mails da equipe do projeto no painel e tem limite baixo de envios por hora, então
   os funcionários não receberiam o link.
4. **Authentication → Providers → Email**: suba `Minimum password length` para 8, o mesmo
   mínimo das telas do app. Sem isso, a API do Supabase ainda aceita senhas de 6 caracteres.

---

## Fotos, espaço e velocidade

O registro fotográfico é o que faz o app crescer: uma câmera de celular entrega de 4 a
12 MB por foto, e oito fotos por dia em três obras passam de 1 GB por mês de armazenamento.
O app trata isso em quatro frentes.

**Preparo no aparelho.** Antes de subir, a foto é reduzida para 1920 px no lado maior e
recodificada em WebP, com JPEG de reserva para navegador antigo. São 1920 px porque o
quadro impresso tem cerca de 45 mm — isso dá aproximadamente 300 dpi no papel, o que
preserva fissura, infiltração e trinca na folha e no PDF. A redução desce de dobro em
dobro, respeitando um teto de 12 MP por canvas: sem esse teto o Safari do iPhone recusa
a imagem de 48 MP e devolve um quadro em branco sem avisar.

**Duas versões por foto.** Sobe a cheia, que vai para a folha, e uma miniatura de 400 px.
A grade do formulário carrega só a miniatura, porque na tela o quadro nunca passa de
200 px. Abrir um dia para editar passou a custar cerca de 30 kB em vez de alguns MB.

**Nada de arquivo órfão.** O upload acontece no instante em que o vistoriador escolhe a
foto, antes de salvar. Trocar a foto, abandonar o diário, excluir o dia ou excluir a obra
deixava o arquivo pago no bucket, invisível pelo app. Agora o salvamento varre a pasta do
diário e descarta o que não está mais referenciado, e as exclusões apagam a pasta inteira.

**Menos ida e volta.** A folha e a tela de edição assinam todas as URLs em uma requisição
só, com `createSignedUrls`. Antes era uma requisição por foto mais uma por assinatura:
onze idas ao Supabase para abrir um dia com oito fotos. O nome do arquivo é UUID, então o
conteúdo nunca muda e os anexos são servidos com cache de um ano na borda.

No banco, o histórico guarda o total de pessoas, a contagem de serviços e o número de
fotos em colunas inteiras mantidas por trigger. Antes a tela baixava os blocos `efetivo` e
`servicos` inteiros de até 200 dias apenas para somar e contar.

### Conferir o espaço usado

Duas visões de manutenção respondem isso pelo SQL Editor do painel. Elas ficam legíveis
apenas para o `service_role`, não para quem usa o app.

```sql
-- quanto cada obra ocupa no bucket
select * from public.espaco_por_obra;

-- arquivos cujo diário não existe mais, herdados de antes da limpeza automática
select count(*) as arquivos, round(sum(bytes) / 1048576.0, 1) as mb
from public.anexos_orfaos;
```

Para apagar o que a segunda consulta encontrar, use o painel em **Storage → diario-anexos**
ou a API de Storage com a `service_role`. Apagar a linha em `storage.objects` pelo SQL não
libera o arquivo no armazenamento.

## Estrutura

```
src/
├─ app/
│  ├─ page.tsx                    histórico de diários, com filtro por obra
│  ├─ login/                      entrar e criar conta (server actions)
│  ├─ obras/                      lista, cadastro, cabeçalho e equipe da obra
│  └─ diarios/
│     ├─ novo/                    novo diário, já pré-preenchido
│     ├─ [id]/                    folha pronta para impressão
│     └─ [id]/editar/             edição do dia
├─ components/
│  ├─ DiarioForm.tsx              formulário do dia (client component)
│  ├─ Folha.tsx                   a folha impressa, layout CAPE
│  └─ TopBar.tsx
├─ lib/
│  ├─ imagem.ts                   reduz e recodifica a foto no aparelho
│  ├─ tipos.ts                    tipos e utilidades de data/efetivo/clima
│  └─ supabase/
│     ├─ anexos.ts                bucket: assinatura em lote e limpeza
│     ├─ client.ts                cliente de navegador
│     └─ server.ts                cliente de servidor
└─ middleware.ts                  renova a sessão e protege as rotas
supabase/schema.sql               tabelas, RLS e funções — cole no SQL Editor
```

## Identidade visual

Carmim `#b81105`, tipografia IBM Plex Sans / IBM Plex Sans Condensed / JetBrains Mono,
tokens de cor em `src/app/globals.css`, com tema claro e escuro e paleta clara forçada na impressão.

## Próximos passos naturais

- Funcionamento offline no canteiro (service worker + fila de sincronização).
- Modelo B — RDO completo, para obra com contrato, medição e fiscalização.
- Exportação do mês em CSV para consolidar efetivo, horas paradas e serviços.

---

CAPE — Consultoria, Avaliações e Perícias de Engenharia
