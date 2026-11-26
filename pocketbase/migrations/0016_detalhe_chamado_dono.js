// Guarda de rota /chamados/:id: "equipe OU dono do chamado".
//
// Relato do usuário (continuação da 0015): ao abrir o detalhe do PRÓPRIO
// chamado pelo Painel, o usuário comum recebia "Acesso não autorizado" — o
// guarda SomenteEquipe na rota bloqueava o dono. O requisito era bloquear o
// ambiente de técnico/admin, não remover o acesso do usuário aos chamados dele.
//
// Frontend: novo guarda SomenteDonoOuEquipe (em src/components/Protegida.tsx) —
// a equipe passa direto; o comum é testado pela própria regra de view da API
// (getOne: passou = dono, falhou = AcessoNegado reutilizando a tela existente).
//
// Backend (esta migração): a regra de view da coleção chamados já era
// "equipe OU solicitante_id.usuario_id = eu", mas ficava declarada só como
// texto na 0002; aqui ela é recolocada explicitamente (idempotente) para casar
// com o guarda do frontend e sobreviver a replays. Nenhum hook de protocolo,
// criticidade ou SLA é tocado; nenhuma escrita do comum é aberta — update
// segue só para admin/técnico.
migrate(
  (app) => {
    const equipe =
      "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'tecnico')"
    const dono = 'solicitante_id.usuario_id = @request.auth.id'

    const chamados = app.findCollectionByNameOrId('chamados')
    chamados.listRule = `@request.auth.id != '' && ((${equipe}) || ${dono})`
    chamados.viewRule = `@request.auth.id != '' && ((${equipe}) || ${dono})`
    // Escritas permanecem fechadas ao comum (classificação/cancelamento são
    // fluxos de equipe): nada muda aqui além de explicitar create como na 0015.
    chamados.createRule = `(${equipe}) || ${dono}`
    app.save(chamados)
  },
  (app) => {
    const equipe =
      "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'tecnico')"

    const chamados = app.findCollectionByNameOrId('chamados')
    chamados.listRule = equipe
    chamados.viewRule = equipe
    chamados.createRule = "@request.auth.id != ''"
    app.save(chamados)
  },
)
