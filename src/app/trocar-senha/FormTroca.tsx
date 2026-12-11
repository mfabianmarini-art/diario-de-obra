"use client";

import { useActionState } from "react";
import { sair } from "../login/actions";
import { trocarSenha, type EstadoTroca } from "./actions";

const INICIAL: EstadoTroca = {};

export default function FormTroca({ provisoria }: { provisoria: boolean }) {
  const [estado, enviar, pendente] = useActionState(trocarSenha, INICIAL);

  return (
    <div className="auth">
      <span className="mark">
        CAPE<small>Consultoria, Avaliações e Perícias de Engenharia</small>
      </span>

      <h2>Crie uma senha nova</h2>
      <p className="sub">
        {provisoria
          ? "Você entrou com uma senha provisória. Escolha uma senha só sua para continuar."
          : "Escolha a senha que você vai usar para entrar daqui em diante."}
      </p>

      {estado.erro ? <p className="aviso">{estado.erro}</p> : null}

      <form action={enviar}>
        <div className="f">
          <label htmlFor="senha">Nova senha</label>
          <input
            id="senha"
            name="senha"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
          />
        </div>

        <div className="f">
          <label htmlFor="confirma">Repita a nova senha</label>
          <input
            id="confirma"
            name="confirma"
            type="password"
            autoComplete="new-password"
            minLength={8}
            required
          />
        </div>

        <button className="btn primary" type="submit" disabled={pendente}>
          {pendente ? "Aguarde…" : "Salvar senha"}
        </button>
      </form>

      <form action={sair} style={{ marginTop: 20 }}>
        <button className="btn ghost" type="submit">
          Sair
        </button>
      </form>
    </div>
  );
}
