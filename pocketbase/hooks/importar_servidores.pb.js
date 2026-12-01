// POST /backend/v1/importar-servidores — importa/atualiza o cadastro de
// SERVIDORES a partir de um arquivo CSV exportado do dbcadastro
// (\\smspses10\sys_help\dbcadastro), que a nuvem não alcança.
//
// Roda como hook no servidor, sob sessão de ADMIN ($apis.requireAuth +
// checagem do perfil), usando a API interna do PocketBase (app.*) — SEM as
// regras de API da 0015, que continuam valendo para o REST normal. O frontend
// envia o arquivo em multipart (campo "arquivo"); o parse e o UPSERT rodam
// aqui, no servidor, num único request (nada de loop no navegador). O corpo é
// JSON { csv: "<conteúdo do arquivo>" } — o navegador só lê o texto do arquivo
// (File.text()), sem parse nem validação dele; todo o trabalho é do servidor.
//
// Comportamento (UPSERT, idempotente):
//   - cada linha é localizada pela MATRÍCULA normalizada (trim + lowercase +
//     sem acento na comparação), o mesmo espírito da migração 0014;
//   - existe: atualiza os campos vindos do arquivo (nome, login_rede, cargo,
//     funcao, unidade, andar, sala, ramal, ativo, setor por nome — criando o
//     setor se for novo) e PRESERVA usuario_id (vínculo de conta) e qualquer
//     campo que o arquivo não traga. Nunca apaga registros ausentes;
//   - não existe: cria (usuario_id vazio — vínculo segue na gestão de contas);
//   - matrícula repetida no MESMO arquivo: vale a ÚLTIMA linha (mesma regra
//     da 0014, que mantém o registro mais recente).
//
// Tudo o que o callback usa (chave, parseCsv, aliases...) é declarado DENTRO
// dele: a JSVM do PocketBase roda callbacks em pool separado e não enxerga
// declarações de topo de arquivo.
//
// Formato do arquivo: CSV com cabeçalho na 1ª linha, separador ; ou , (o que
// o cabeçalho indicar), campos opcionais entre aspas. Colunas aceitas
// (caixa/acentos livres): matricula, nome, login_rede (ou "login rede"/login),
// cargo, funcao, unidade, andar, sala, ramal, ativo (s/n/sim/nao/true/false/
// 1/0), setor. Colunas extras são ignoradas; colunas ausentes preservam o
// valor atual do servidor. XLSX não é aceito: salvar como CSV antes.
//
// Resumo devolvido: { linhas_lidas, criados, atualizados, ignorados,
// setores_criados, erros: [{ motivo, exemplo }] }.

routerAdd(
  'POST',
  '/backend/v1/importar-servidores',
  (e) => {
    // tolerante: caixa, espaços e acentos fora — mesma normalização da 0014
    const chave = (v) =>
      String(v || '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')

    const textoDe = (row, campo) => {
      const v = row[campo]
      if (v === undefined || v === null) return ''
      return String(v).trim()
    }

    // "ativo" tolerante: S/N, sim/não, true/false, 1/0 — vazio = não altera
    const boolDe = (row) => {
      const bruto = chave(row.ativo)
      if (bruto === '') return null
      if (['s', 'sim', 'true', '1', 'x', 'verdadeiro'].includes(bruto)) return true
      if (['n', 'nao', 'false', '0', 'falso'].includes(bruto)) return false
      return null
    }

    // CSV: separador único (detectado no cabeçalho: ; vence , se tiver os dois),
    // campos entre aspas duplas (aspas dobradas = aspa literal; quebra de linha
    // dentro de aspas é conteúdo), cabeçalho com BOM.
    const parseCsv = (texto) => {
      const limpo = String(texto || '').replace(/^\uFEFF/, '')
      const primeiraQuebra = limpo.indexOf('\n')
      const cabecalho = primeiraQuebra === -1 ? limpo : limpo.slice(0, primeiraQuebra)
      const delim =
        (cabecalho.match(/;/g) || []).length >= (cabecalho.match(/,/g) || []).length ? ';' : ','

      const linhas = []
      let campo = ''
      let entreAspas = false
      let linha = []
      const fecharCampo = () => {
        linha.push(campo)
        campo = ''
      }
      const fecharLinha = () => {
        fecharCampo()
        linhas.push(linha)
        linha = []
      }
      for (let i = 0; i < limpo.length; i++) {
        const c = limpo[i]
        if (entreAspas) {
          if (c === '"') {
            if (limpo[i + 1] === '"') {
              campo += '"'
              i++
            } else entreAspas = false
          } else campo += c
          continue
        }
        if (c === '"') {
          entreAspas = true
        } else if (c === delim) {
          fecharCampo()
        } else if (c === '\n') {
          fecharLinha()
        } else if (c !== '\r') {
          campo += c
        }
      }
      if (campo !== '' || linha.length > 0) fecharLinha()
      return linhas.filter((l) => l.some((celula) => celula.trim() !== ''))
    }

    const auth = e.auth
    if (!auth || auth.getString('perfil') !== 'admin') {
      throw new ForbiddenError('Apenas administradores podem importar o cadastro.')
    }

    // corpo JSON { csv: "<conteúdo do arquivo>" }
    const body = e.requestInfo().body || {}
    const conteudo = typeof body.csv === 'string' ? body.csv : ''
    if (!conteudo.trim()) {
      throw new BadRequestError(
        'Nenhum conteúdo recebido. Anexe o CSV na tela de importação e tente de novo.',
      )
    }
    // defesa contra XLSX renomeado: planilha zipada começa com os bytes "PK"
    if (conteudo.slice(0, 2) === 'PK') {
      throw new BadRequestError(
        'Este arquivo parece ser uma planilha XLSX: salve-o como CSV (no Excel: Arquivo > Salvar como > CSV) e importe o CSV.',
      )
    }
    const texto = conteudo

    const brutas = parseCsv(texto)
    if (brutas.length < 2) {
      throw new BadRequestError(
        'Arquivo sem dados: precisa do cabeçalho na 1ª linha e ao menos uma linha de servidor.',
      )
    }
    const MAX_LINHAS = 20000
    if (brutas.length > MAX_LINHAS) {
      throw new BadRequestError(
        'Arquivo muito grande (mais de ' + MAX_LINHAS + ' linhas). Divida a importação.',
      )
    }

    // cabeçalho aceito (caixa/acentos livres) → campo do cadastro
    const ALIASES = {
      matricula: 'matricula',
      nome: 'nome',
      'login rede': 'login_rede',
      login_rede: 'login_rede',
      login: 'login_rede',
      cargo: 'cargo',
      funcao: 'funcao',
      unidade: 'unidade',
      andar: 'andar',
      sala: 'sala',
      ramal: 'ramal',
      ativo: 'ativo',
      situacao: 'ativo',
      setor: 'setor',
      'setor nome': 'setor',
    }
    const CAMPOS_TEXTO = ['login_rede', 'cargo', 'funcao', 'unidade', 'andar', 'sala', 'ramal']

    // cabeçalho → índice de coluna
    const cabecalho = brutas[0].map((h) => chave(h))
    const colunas = {}
    for (let i = 0; i < cabecalho.length; i++) {
      const campo = ALIASES[cabecalho[i]]
      if (campo && colunas[campo] === undefined) colunas[campo] = i
    }
    if (colunas.matricula === undefined) {
      throw new BadRequestError(
        'CSV sem a coluna obrigatória "matricula". Cabeçalho lido: ' + brutas[0].join(' | '),
      )
    }
    if (colunas.nome === undefined) {
      throw new BadRequestError('CSV sem a coluna obrigatória "nome".')
    }

    // linhas → objetos {campo: valor}; a ÚLTIMA ocorrência de cada matrícula vence
    const porMatricula = {}
    let semMatricula = 0
    for (let i = 1; i < brutas.length; i++) {
      const celulas = brutas[i]
      const row = {}
      for (const campo of Object.keys(colunas)) {
        const idx = colunas[campo]
        row[campo] = idx < celulas.length ? celulas[idx] : ''
      }
      const m = textoDe(row, 'matricula')
      if (!m) {
        semMatricula++
        continue
      }
      porMatricula[chave(m)] = { ...row, matricula: m.trim() }
    }

    const erros = []
    const anotarErro = (motivo) => {
      if (erros.length < 5 && !erros.some((x) => x.motivo === motivo)) {
        erros.push({ motivo, exemplo: motivo })
      }
    }

    // setores existentes (nome tolerante → id); nomes novos são criados
    const setorIdPorNome = {}
    for (const s of app.findRecordsByFilter('setores', '', '', 0, 0)) {
      setorIdPorNome[chave(s.getString('nome'))] = s.id
    }
    let setoresCriados = 0

    const servidoresCol = app.findCollectionByNameOrId('servidores')
    const setoresCol = app.findCollectionByNameOrId('setores')

    // mapa de matrículas existentes (normalizada → id), carregado sob demanda:
    // cobre matrículas gravadas com caixa/espaço diferente do arquivo (0014)
    let mapaExistentes = null
    const buscarExistente = (m) => {
      let rec = null
      try {
        rec = app.findFirstRecordByFilter('servidores', 'matricula = {:m}', { m: m })
      } catch (_) {
        rec = null
      }
      if (rec) return rec
      if (mapaExistentes === null) {
        mapaExistentes = {}
        let pagina = 0
        while (true) {
          const lote = app.findRecordsByFilter('servidores', '', '', 500, pagina * 500)
          for (const r of lote) {
            const k = chave(r.getString('matricula'))
            if (k && mapaExistentes[k] === undefined) mapaExistentes[k] = r.id
          }
          if (lote.length < 500) break
          pagina++
        }
      }
      const id = mapaExistentes[m]
      if (!id) return null
      try {
        return app.findRecordById('servidores', id)
      } catch (_) {
        return null
      }
    }

    let criados = 0
    let atualizados = 0
    let ignorados = 0

    for (const m of Object.keys(porMatricula)) {
      const row = porMatricula[m]
      const nome = textoDe(row, 'nome')
      if (!nome) {
        ignorados++
        anotarErro('linha com matrícula mas sem nome — informe o nome do servidor')
        continue
      }

      // setor por nome (cria se for novo)
      let setorId = ''
      const setorNome = textoDe(row, 'setor')
      if (setorNome) {
        const k = chave(setorNome)
        if (setorIdPorNome[k]) {
          setorId = setorIdPorNome[k]
        } else {
          try {
            const novoSetor = new Record(setoresCol)
            novoSetor.set('nome', setorNome.slice(0, 200))
            novoSetor.set('sigla', '')
            app.save(novoSetor)
            setorIdPorNome[k] = novoSetor.id
            setorId = novoSetor.id
            setoresCriados++
          } catch (err) {
            ignorados++
            anotarErro(
              'não foi possível criar o setor "' +
                setorNome +
                '": ' +
                (err && err.message ? err.message : err),
            )
            continue
          }
        }
      }

      const existente = buscarExistente(m)
      try {
        if (existente) {
          // atualização: só os campos vindos do arquivo; usuario_id e o resto do
          // registro ficam intactos (vínculo de conta e credenciais preservados)
          let mudou = false
          if (existente.getString('nome') !== nome) {
            existente.set('nome', nome)
            mudou = true
          }
          for (const campo of CAMPOS_TEXTO) {
            if (colunas[campo] === undefined) continue // arquivo não traz: preserva
            const v = textoDe(row, campo)
            if (v !== existente.getString(campo)) {
              existente.set(campo, v)
              mudou = true
            }
          }
          const ativo = boolDe(row)
          if (ativo !== null && ativo !== existente.getBool('ativo')) {
            existente.set('ativo', ativo)
            mudou = true
          }
          if (setorId && setorId !== existente.getString('setor_id')) {
            existente.set('setor_id', setorId)
            mudou = true
          }
          const gravada = existente.getString('matricula')
          if (chave(gravada) === m && gravada !== row.matricula) {
            existente.set('matricula', row.matricula) // normaliza caixa/espaço
            mudou = true
          }
          if (mudou) app.save(existente)
          atualizados++ // mudou ou nada a mudar — 2ª passada não cria nada
        } else {
          const novo = new Record(servidoresCol)
          novo.set('matricula', row.matricula)
          novo.set('nome', nome)
          for (const campo of CAMPOS_TEXTO) {
            novo.set(campo, colunas[campo] !== undefined ? textoDe(row, campo) : '')
          }
          novo.set('ativo', boolDe(row) === null ? true : boolDe(row))
          if (setorId) novo.set('setor_id', setorId)
          // usuario_id fica vazio: o vínculo de conta é feito na gestão de contas
          app.save(novo)
          if (mapaExistentes) mapaExistentes[m] = novo.id
          criados++
        }
      } catch (err) {
        ignorados++
        anotarErro(
          'erro ao gravar a matrícula ' + m + ': ' + (err && err.message ? err.message : err),
        )
      }
    }

    if (semMatricula > 0) {
      anotarErro(semMatricula + ' linha(s) sem matrícula — coluna matrícula vazia no arquivo')
    }

    console.log(
      '[importar-servidores] lidas=' +
        Object.keys(porMatricula).length +
        ' criados=' +
        criados +
        ' atualizados=' +
        atualizados +
        ' ignorados=' +
        ignorados +
        ' setores_criados=' +
        setoresCriados,
    )

    return e.json(200, {
      linhas_lidas: Object.keys(porMatricula).length,
      criados,
      atualizados,
      ignorados,
      setores_criados: setoresCriados,
      erros,
    })
  },
  $apis.requireAuth(),
)
