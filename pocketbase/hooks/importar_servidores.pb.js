// POST /backend/v1/importar-servidores — importa/atualiza o cadastro de
// SERVIDORES a partir de um arquivo exportado do dbcadastro
// (\\smspses10\sys_help\dbcadastro), que a nuvem não alcança.
//
// Roda como hook no servidor, sob sessão de ADMIN ($apis.requireAuth +
// checagem do perfil), usando a API interna do PocketBase (app.*) — SEM as
// regras de API da 0015, que continuam valendo para o REST normal. O frontend
// envia o arquivo como texto; o parse e o UPSERT rodam aqui, no servidor, num
// único request (nada de loop no navegador). O corpo é JSON:
//   { csv: "<conteúdo do arquivo CSV>" }   — fluxo antigo, intacto;
//   { html: "<conteúdo do arquivo .html>" }— exportação "salvar resultados
//     como" em HTML: extrai as tabelas, mapeia os cabeçalhos das colunas para
//     as linhas e converte para o CSV normalizado antes de importar.
//
// POST /backend/v1/converter-html — recebe { html } e devolve { csv, colunas,
// linhas } SEM importar nada: o admin confere o mapeamento antes de gravar.
//
// Comportamento da importação (UPSERT, idempotente):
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
// Tudo o que um callback usa (chave, parse, aliases...) é declarado DENTRO
// dele: a JSVM do PocketBase roda callbacks em pool separado e não enxerga
// declarações de topo de arquivo.
//
// Formato do arquivo: CSV com cabeçalho na 1ª linha, separador ; ou , (o que
// o cabeçalho indicar), campos opcionais entre aspas — OU HTML com a(s)
// tabela(s) exportada(s) do banco (HTML gerado por máquina de exportação, não
// HTML arbitrário da web). Colunas aceitas (caixa/acentos livres): matricula,
// nome, login_rede (ou "login rede"/login), cargo, funcao, unidade, andar,
// sala, ramal, ativo (s/n/sim/nao/true/false/1/0), setor. Colunas extras são
// ignoradas; colunas ausentes preservam o valor atual do servidor. XLSX não
// é aceito: salvar como CSV/HTML antes.
//
// Resumo da importação: { linhas_lidas, criados, atualizados, ignorados,
// setores_criados, erros: [{ motivo, exemplo }] }.
// Resposta do conversor: { csv, colunas: [], linhas }.

routerAdd(
  'POST',
  '/backend/v1/converter-html',
  (e) => {
    const auth = e.auth
    if (!auth || auth.getString('perfil') !== 'admin') {
      throw new ForbiddenError('Apenas administradores podem converter arquivos.')
    }

    // tolerante: caixa, espaços e acentos fora — mesma normalização da 0014
    const chave = (v) =>
      String(v || '')
        .trim()
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')

    // decodifica entidades HTML comuns + limpa tags internas e espaços
    const limparCelula = (bruto) => {
      let t = String(bruto || '')
      t = t.replace(/<[^>]*>/g, ' ') // tags internas (ex.: <br>, <font>)
      t = t
        .replace(/&nbsp;/gi, ' ')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&amp;/gi, '&')
      t = t.replace(/&#(\d+);/g, (_, n) => {
        const code = parseInt(n, 10)
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
      })
      return t.replace(/\s+/g, ' ').trim()
    }

    // Extrai tabelas: emparelha blocos <table ...> ... </table> na ordem
    // (aninhamento é raro em exportação de banco; se houver, as células das
    // internas somam na contagem e a maior tabela ainda vence).
    const extrairTabelas = (html) => {
      const tabelas = []
      const re = /<\s*table[^>]*>([\s\S]*?)<\s*\/\s*table\s*>/gi
      let m
      while ((m = re.exec(html)) !== null) {
        const corpo = m[1]
        const linhas = []
        const reTr = /<\s*tr[^>]*>([\s\S]*?)<\s*\/\s*tr\s*>/gi
        let tr
        while ((tr = reTr.exec(corpo)) !== null) {
          const celulas = []
          const reTd = /<\s*(td|th)[^>]*>([\s\S]*?)<\s*\/\s*\1\s*>/gi
          let td
          while ((td = reTd.exec(tr[1])) !== null) {
            celulas.push(limparCelula(td[2]))
          }
          if (celulas.length) linhas.push(celulas)
        }
        if (linhas.length) tabelas.push(linhas)
      }
      return tabelas
    }

    // Campos com ; " ou quebra de linha vão entre aspas duplas (aspas dobradas)
    const escaparCsv = (v) => {
      const s = String(v == null ? '' : v)
      if (s.includes(';') || s.includes('"') || s.includes('\n')) {
        return '"' + s.replace(/"/g, '""') + '"'
      }
      return s
    }

    // HTML → { cabecalho (normalizado), linhas, csv }. A MAIOR tabela é a de
    // dados; a 1ª linha dela é o cabeçalho, as demais são os dados.
    const linhasDeHtml = (html) => {
      const limpo = String(html || '').replace(/^\uFEFF/, '')
      const tabelas = extrairTabelas(limpo)
      if (!tabelas.length) return { cabecalho: [], linhas: [], csv: '' }

      let melhor = null
      for (const linhas of tabelas) {
        if (!melhor || linhas.length > melhor.linhas.length) melhor = { linhas }
      }

      const cabecalho = (melhor.linhas[0] || []).map((c) => c.trim())
      const linhas = melhor.linhas.slice(1)
      const csv = [cabecalho]
        .concat(linhas)
        .map((l) => l.map(escaparCsv).join(';'))
        .join('\n')
      return { cabecalho: cabecalho.map(chave), linhas, csv }
    }

    const body = e.requestInfo().body || {}
    const html = typeof body.html === 'string' ? body.html : ''
    if (!html.trim()) {
      throw new BadRequestError(
        'Nenhum conteúdo recebido. Anexe o arquivo .html na tela de conversão e tente de novo.',
      )
    }
    // defesa contra XLSX renomeado: planilha zipada começa com os bytes "PK"
    if (html.slice(0, 2) === 'PK') {
      throw new BadRequestError(
        'Este arquivo parece ser uma planilha XLSX: salve-o como HTML ou CSV e tente de novo.',
      )
    }

    const r = linhasDeHtml(html)
    if (!r.cabecalho.length) {
      throw new BadRequestError(
        'Nenhuma tabela encontrada no HTML. Confirme que o arquivo é a exportação do ' +
          'dbcadastro (resultado em tabela HTML) e tente de novo.',
      )
    }
    if (r.cabecalho.every((c) => !c.trim())) {
      throw new BadRequestError('A tabela do HTML não tem cabeçalho legível.')
    }

    console.log(
      '[converter-html] colunas=' +
        r.cabecalho.length +
        ' linhas=' +
        r.linhas.length +
        ' cabecalho=' +
        r.cabecalho.join(','),
    )

    return e.json(200, {
      csv: r.csv,
      colunas: r.cabecalho,
      linhas: r.linhas.length,
    })
  },
  $apis.requireAuth(),
)

routerAdd(
  'POST',
  '/backend/v1/importar-servidores',
  (e) => {
    const auth = e.auth
    if (!auth || auth.getString('perfil') !== 'admin') {
      throw new ForbiddenError('Apenas administradores podem importar o cadastro.')
    }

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

    // decodifica entidades HTML comuns + limpa tags internas e espaços
    const limparCelula = (bruto) => {
      let t = String(bruto || '')
      t = t.replace(/<[^>]*>/g, ' ') // tags internas (ex.: <br>, <font>)
      t = t
        .replace(/&nbsp;/gi, ' ')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;|&apos;/gi, "'")
        .replace(/&amp;/gi, '&')
      t = t.replace(/&#(\d+);/g, (_, n) => {
        const code = parseInt(n, 10)
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
      })
      return t.replace(/\s+/g, ' ').trim()
    }

    // Extrai tabelas (ver comentário da rota de conversão)
    const extrairTabelas = (html) => {
      const tabelas = []
      const re = /<\s*table[^>]*>([\s\S]*?)<\s*\/\s*table\s*>/gi
      let m
      while ((m = re.exec(html)) !== null) {
        const corpo = m[1]
        const linhas = []
        const reTr = /<\s*tr[^>]*>([\s\S]*?)<\s*\/\s*tr\s*>/gi
        let tr
        while ((tr = reTr.exec(corpo)) !== null) {
          const celulas = []
          const reTd = /<\s*(td|th)[^>]*>([\s\S]*?)<\s*\/\s*\1\s*>/gi
          let td
          while ((td = reTd.exec(tr[1])) !== null) {
            celulas.push(limparCelula(td[2]))
          }
          if (celulas.length) linhas.push(celulas)
        }
        if (linhas.length) tabelas.push(linhas)
      }
      return tabelas
    }

    const escaparCsv = (v) => {
      const s = String(v == null ? '' : v)
      if (s.includes(';') || s.includes('"') || s.includes('\n')) {
        return '"' + s.replace(/"/g, '""') + '"'
      }
      return s
    }

    // HTML → { cabecalho (normalizado), linhas, csv } — a maior tabela vence
    const linhasDeHtml = (html) => {
      const limpo = String(html || '').replace(/^\uFEFF/, '')
      const tabelas = extrairTabelas(limpo)
      if (!tabelas.length) return { cabecalho: [], linhas: [], csv: '' }

      let melhor = null
      for (const linhas of tabelas) {
        if (!melhor || linhas.length > melhor.linhas.length) melhor = { linhas }
      }

      const cabecalho = (melhor.linhas[0] || []).map((c) => c.trim())
      const linhas = melhor.linhas.slice(1)
      const csv = [cabecalho]
        .concat(linhas)
        .map((l) => l.map(escaparCsv).join(';'))
        .join('\n')
      return { cabecalho: cabecalho.map(chave), linhas, csv }
    }

    // CSV: separador único (detectado no cabeçalho: ; vence , se tiver os dois),
    // campos entre aspas duplas (aspas dobradas = aspa literal; quebra de linha
    // dentro de aspas é conteúdo), cabeçalho com BOM.
    const linhasDeCsv = (texto) => {
      const limpo = String(texto || '').replace(/^\uFEFF/, '')
      const primeiraQuebra = limpo.indexOf('\n')
      const cabecalhoLinha = primeiraQuebra === -1 ? limpo : limpo.slice(0, primeiraQuebra)
      const delim =
        (cabecalhoLinha.match(/;/g) || []).length >= (cabecalhoLinha.match(/,/g) || []).length
          ? ';'
          : ','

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
      const validas = linhas.filter((l) => l.some((celula) => celula.trim() !== ''))
      if (!validas.length) return { cabecalho: [], linhas: [], csv: '' }
      return {
        cabecalho: validas[0].map(chave),
        linhas: validas.slice(1),
        csv: validas.map((l) => l.map(escaparCsv).join(';')).join('\n'),
      }
    }

    // CSV ou HTML? É HTML se contém uma <table> (exportação "salvar
    // resultados como" em HTML de banco; um CSV de cadastro não tem <table>).
    const linhasDeTexto = (texto) => {
      // defesa contra XLSX renomeado: planilha zipada começa com os bytes "PK"
      if (String(texto || '').slice(0, 2) === 'PK') {
        throw new BadRequestError(
          'Este arquivo parece ser uma planilha XLSX: salve-o como CSV (no Excel: Arquivo > Salvar como > CSV) e importe o CSV.',
        )
      }
      if (/<\s*table[\s>]/i.test(String(texto || ''))) return linhasDeHtml(texto)
      return linhasDeCsv(texto)
    }

    // corpo JSON { csv } OU { html }
    const body = e.requestInfo().body || {}
    const csv = typeof body.csv === 'string' ? body.csv : ''
    const html = typeof body.html === 'string' ? body.html : ''
    if (!csv.trim() && !html.trim()) {
      throw new BadRequestError(
        'Nenhum conteúdo recebido. Anexe o arquivo na tela de importação e tente de novo.',
      )
    }

    const r = linhasDeTexto(csv || html)
    const brutas = [r.cabecalho].concat(r.linhas).filter((l) => l.length > 0)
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
    const cabecalho = brutas[0]
    const colunas = {}
    for (let i = 0; i < cabecalho.length; i++) {
      const campo = ALIASES[chave(cabecalho[i])]
      if (campo && colunas[campo] === undefined) colunas[campo] = i
    }
    if (colunas.matricula === undefined) {
      throw new BadRequestError(
        'Arquivo sem a coluna obrigatória "matricula". Cabeçalho lido: ' + brutas[0].join(' | '),
      )
    }
    if (colunas.nome === undefined) {
      throw new BadRequestError('Arquivo sem a coluna obrigatória "nome".')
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
          for (const rr of lote) {
            const k = chave(rr.getString('matricula'))
            if (k && mapaExistentes[k] === undefined) mapaExistentes[k] = rr.id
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
