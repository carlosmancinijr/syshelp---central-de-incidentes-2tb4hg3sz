// Fechamento do controle de permissões de ponta a ponta.
//
// Relato do usuário: em teste, uma conta COMUM conseguiu acessar o ambiente
// do técnico. Falha raiz encontrada nas REGRAS DE API (frontend sozinho não
// basta — e os guardas de rota já existiam):
//
// 1) users.updateRule (desde a 0004): "id = @request.auth.id || admin" —
//    qualquer usuário podia alterar o PRÓPRIO perfil para tecnico/admin pela
//    API e assim "herdar" o ambiente do técnico. Volta a travar perfil e
//    matrícula (como na 0001) e passa a travar também o e-mail, que é
//    identidade de login.
// 2) users.listRule: qualquer logado listava TODAS as contas (nome, matrícula
//    de todos os servidores). A listagem fica só para o admin — a única tela
//    que lista contas é /contas. O viewRule continua aberto porque o expand
//    de cancelado_por/responsavel_id no detalhe do chamado precisa dele.
// 3) servidores (list/view): qualquer logado via TODOS os cadastros — nome,
//    matrícula, ramal e sala de todo mundo. Fica restrito a admin/técnico
//    (que buscam solicitante em /novo) e ao PRÓPRIO vínculo da conta
//    (usuario_id = eu, ou matrícula = a minha), que /novo usa para preencher
//    os dados do solicitante automaticamente.
// 4) setores/sla_regras/sla_calendario (list/view): dados de gestão, agora
//    só para admin/técnico. O painel do usuário comum degrada sem as metas
//    de SLA (mostra a linha sem a meta), o que é o comportamento desejado.
//    categorias segue legível a qualquer logado — o nome da categoria aparece
//    no detalhe do chamado do próprio solicitante via expand.
// 5) chamados.createRule: era só "logado" — um comum podia abrir chamado em
//    nome de OUTRO servidor (solicitante_id de alguém). Agora exige que o
//    solicitante seja o próprio usuário (ou que quem abre seja admin/técnico).
//    Fluxos provados continuam: /novo do comum usa o vínculo dele (0014),
//    protocolo segue gerado no hook do servidor, criticidade idem.
//
// Escritas em servidores/setores/categorias/sla_* continuam só admin, e em
// chamados só admin/técnico (cancelamento e classificação não mudam).
//
// Idempotente: sempre recalcula as regras (aplicar duas vezes dá no mesmo).
migrate(
  (app) => {
    const equipe =
      "@request.auth.id != '' && (@request.auth.perfil = 'admin' || @request.auth.perfil = 'tecnico')"
    const soAdmin = "@request.auth.id != '' && @request.auth.perfil = 'admin'"

    // 1) contas: nenhum usuário se promove, nenhum lista a base toda
    const users = app.findCollectionByNameOrId('_pb_users_auth_')
    users.listRule = soAdmin
    users.viewRule = "@request.auth.id != ''"
    users.updateRule =
      "@request.auth.id != '' && ((id = @request.auth.id && @request.body.perfil:changed = false && @request.body.matricula:changed = false && @request.body.email:changed = false) || @request.auth.perfil = 'admin')"
    users.deleteRule = soAdmin
    app.save(users)

    // 2) servidores: equipe vê tudo; o comum, só o próprio cadastro
    const servidores = app.findCollectionByNameOrId('servidores')
    const proprioVinculo = 'usuario_id = @request.auth.id || matricula = @request.auth.matricula'
    servidores.listRule = `(${equipe}) || (${proprioVinculo})`
    servidores.viewRule = servidores.listRule
    servidores.createRule = soAdmin
    servidores.updateRule = soAdmin
    servidores.deleteRule = soAdmin
    app.save(servidores)

    // 3) gestão: leitura para a equipe, escrita para o admin
    for (const nome of ['setores', 'sla_regras', 'sla_calendario']) {
      const col = app.findCollectionByNameOrId(nome)
      col.listRule = equipe
      col.viewRule = equipe
      col.createRule = soAdmin
      col.updateRule = soAdmin
      col.deleteRule = soAdmin
      app.save(col)
    }

    // 4) chamado só nasce com o solicitante sendo o próprio usuário comum
    const chamados = app.findCollectionByNameOrId('chamados')
    chamados.createRule = `(${equipe}) || solicitante_id.usuario_id = @request.auth.id`
    app.save(chamados)
  },
  (app) => {
    const soAdmin = "@request.auth.id != '' && @request.auth.perfil = 'admin'"

    const users = app.findCollectionByNameOrId('_pb_users_auth_')
    users.listRule = "@request.auth.id != ''"
    users.viewRule = "@request.auth.id != ''"
    users.updateRule =
      "@request.auth.id != '' && (id = @request.auth.id || @request.auth.perfil = 'admin')"
    users.deleteRule = soAdmin
    app.save(users)

    const servidores = app.findCollectionByNameOrId('servidores')
    servidores.listRule = "@request.auth.id != ''"
    servidores.viewRule = "@request.auth.id != ''"
    servidores.createRule = soAdmin
    servidores.updateRule = soAdmin
    servidores.deleteRule = soAdmin
    app.save(servidores)

    for (const nome of ['setores', 'sla_regras', 'sla_calendario']) {
      const col = app.findCollectionByNameOrId(nome)
      col.listRule = "@request.auth.id != ''"
      col.viewRule = "@request.auth.id != ''"
      col.createRule = soAdmin
      col.updateRule = soAdmin
      col.deleteRule = soAdmin
      app.save(col)
    }

    const chamados = app.findCollectionByNameOrId('chamados')
    chamados.createRule = "@request.auth.id != ''"
    app.save(chamados)
  },
)
