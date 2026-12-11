"use client";

import Link from "next/link";
import { useActionState } from "react";
import { cadastrar, entrar, recuperar, type EstadoAuth } from "./actions";

export type ModoAuth = "login" | "cadastro" | "recuperar";

const ACOES = { login: entrar, cadastro: cadastrar, recuperar };

const TEXTOS: Record<ModoAuth, { titulo: string; sub: string; botao: string }> = {
  login: {
    titulo: "Diário de obra",
    sub: "Entre para lançar e consultar os diários das suas obras.",
    botao: "Entrar",
  },
  cadastro: {
    titulo: "Criar conta",
    sub: "A conta dá acesso às obras em que você for incluído.",
    botao: "Criar conta",
  },
  recuperar: {
    titulo: "Esqueci a senha",
    sub: "Informe o e-mail da sua conta. Enviaremos um link para você criar uma senha nova.",
    botao: "Enviar link",
  },
};

export default function FormAuth({ modo, erroInicial }: { modo: ModoAuth; erroInicial?: string }) {
  const [estado, enviar, pendente] = useActionState(ACOES[modo], {
    erro: erroInicial,
  } as EstadoAuth);
  const t = TEXTOS[modo];

  return (
    <div className="auth">
      <span className="mark">
        CAPE<small>Consultoria, Avaliações e Perícias de Engenharia</small>
      </span>

      <h2>{t.titulo}</h2>
      <p className="sub">{t.sub}</p>

      {estado.erro ? <p className="aviso">{estado.erro}</p> : null}
      {estado.aviso ? <p className="aviso ok">{estado.aviso}</p> : null}

      <form action={enviar}>
        {modo === "cadastro" ? (
          <div className="f">
            <label htmlFor="nome">Nome</label>
            <input id="nome" name="nome" type="text" autoComplete="name" />
          </div>
        ) : null}

        <div className="f">
          <label htmlFor="email">E-mail</label>
          <input id="email" name="email" type="email" autoComplete="email" required />
        </div>

        {modo !== "recuperar" ? (
          <div className="f">
            <label htmlFor="senha">Senha</label>
            <input
              id="senha"
              name="senha"
              type="password"
              autoComplete={modo === "cadastro" ? "new-password" : "current-password"}
              required
            />
          </div>
        ) : null}

        <button className="btn primary" type="submit" disabled={pendente}>
          {pendente ? "Aguarde…" : t.botao}
        </button>
      </form>

      <p style={{ marginTop: 20, fontSize: 14, display: "flex", gap: 18, flexWrap: "wrap" }}>
        {modo === "login" ? (
          <>
            <Link href="/login?modo=recuperar">Esqueci a senha</Link>
            <Link href="/login?modo=cadastro">Criar uma conta</Link>
          </>
        ) : modo === "cadastro" ? (
          <Link href="/login">Já tenho conta</Link>
        ) : (
          <Link href="/login">Voltar para o login</Link>
        )}
      </p>
    </div>
  );
}
