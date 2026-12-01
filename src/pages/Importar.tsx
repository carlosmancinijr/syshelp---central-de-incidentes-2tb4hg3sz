import { useEffect, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AlertCircle, CheckCircle2, FileUp, Loader2, ShieldCheck, Upload } from 'lucide-react'
import { getErrorMessage } from '@/lib/pocketbase/errors'

type Resumo = {
  linhas_lidas: number
  criados: number
  atualizados: number
  ignorados: number
  setores_criados: number
  erros: { motivo: string; exemplo: string }[]
}

const RESUMO_VAZIO: Resumo = {
  linhas_lidas: 0,
  criados: 0,
  atualizados: 0,
  ignorados: 0,
  setores_criados: 0,
  erros: [],
}

const fmt = (n: number) => n.toLocaleString('pt-BR')

export default function Importar() {
  const [arquivo, setArquivo] = useState<File | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [erro, setErro] = useState('')
  const [resumo, setResumo] = useState<Resumo | null>(null)
  const [status, setStatus] = useState('')

  useEffect(() => {
    document.title = 'Importar cadastro | SysHelp'
  }, [])

  async function importar() {
    if (!arquivo || enviando) return
    setEnviando(true)
    setErro('')
    setResumo(null)
    setStatus('Importando cadastro...')
    try {
      // O navegador só lê o texto do arquivo (File.text()); o parse e o UPSERT
      // rodam no servidor, num único request (corpo JSON { csv }).
      const csv = await arquivo.text()
      const r = await pb.send('/backend/v1/importar-servidores', {
        method: 'POST',
        body: { csv },
      })
      setResumo({ ...RESUMO_VAZIO, ...r })
      setStatus('Importação concluída.')
    } catch (e) {
      setErro(`Não foi possível importar: ${getErrorMessage(e)}`)
      setStatus('')
    } finally {
      setEnviando(false)
    }
  }

  function trocarArquivo(f: File | null) {
    setArquivo(f)
    setErro('')
    setResumo(null)
    setStatus(f ? `Arquivo selecionado: ${f.name}` : '')
  }

  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Importar cadastro de servidores</h1>
        <p className="text-sm text-slate-500">
          Atualiza o cadastro a partir do arquivo exportado do dbcadastro.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>
            <h2 className="text-base font-semibold">Como funciona</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-slate-600">
          <p>
            <b>1.</b> No computador da rede, exporte o banco{' '}
            <code>\\smspses10\sys_help\dbcadastro</code> em CSV (se estiver em Excel, use{' '}
            <i>Salvar como</i> → <b>CSV</b>).
          </p>
          <p>
            <b>2.</b> Anexe o arquivo abaixo e clique em <b>Importar</b>. A importação roda no
            servidor: cada linha é localizada pela <b>matrícula</b> — se já existe, os dados são
            atualizados; se é novo, o servidor é criado.
          </p>
          <p>
            <b>3.</b> Colunas aceitas: <code>matricula</code> e <code>nome</code> (obrigatórias),
            <code> login_rede</code>, <code>cargo</code>, <code>funcao</code>, <code>unidade</code>,{' '}
            <code>andar</code>, <code>sala</code>, <code>ramal</code>, <code>ativo</code> (s/n,
            sim/não) e <code>setor</code> (por nome — setor novo é criado automaticamente).
            Cabeçalho na primeira linha, separado por <code>;</code> ou <code>,</code>.
          </p>
          <div className="flex items-start gap-2 rounded-md border bg-slate-50 p-3">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <p className="text-xs">
              A operação <b>nunca apaga</b> registros que não vieram no arquivo e{' '}
              <b>preserva vínculos e contas</b>: o vínculo com o usuário do sistema (usuario_id) e
              as credenciais de login de cada servidor continuam como estão. Importar o mesmo
              arquivo duas vezes não duplica nada.
            </p>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 pt-4">
          <div className="space-y-1.5">
            <Label htmlFor="arquivo-csv">Arquivo CSV do dbcadastro</Label>
            <Input
              id="arquivo-csv"
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => trocarArquivo(e.target.files?.[0] ?? null)}
              disabled={enviando}
              className="cursor-pointer"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button onClick={importar} disabled={!arquivo || enviando}>
              {enviando ? (
                <>
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden="true" />
                  Importando...
                </>
              ) : (
                <>
                  <FileUp className="mr-1 h-4 w-4" aria-hidden="true" />
                  Importar
                </>
              )}
            </Button>
            {arquivo && !enviando && (
              <Button variant="outline" type="button" onClick={() => trocarArquivo(null)}>
                Limpar
              </Button>
            )}
          </div>

          <p role="status" className="sr-only">
            {status}
          </p>

          {erro && (
            <Alert variant="destructive">
              <AlertCircle className="h-4 w-4" />
              <AlertDescription>{erro}</AlertDescription>
            </Alert>
          )}

          {resumo && (
            <div className="space-y-3 rounded-md border p-4" aria-live="polite">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                <p className="font-medium">
                  Importação concluída — {fmt(resumo.linhas_lidas)} linha(s) lida(s).
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-md border bg-emerald-50 p-3">
                  <p className="text-2xl font-semibold text-emerald-700">{fmt(resumo.criados)}</p>
                  <p className="text-xs text-emerald-700">novos</p>
                </div>
                <div className="rounded-md border bg-blue-50 p-3">
                  <p className="text-2xl font-semibold text-blue-700">{fmt(resumo.atualizados)}</p>
                  <p className="text-xs text-blue-700">atualizados</p>
                </div>
                <div className="rounded-md border bg-amber-50 p-3">
                  <p className="text-2xl font-semibold text-amber-700">{fmt(resumo.ignorados)}</p>
                  <p className="text-xs text-amber-700">ignorados</p>
                </div>
                <div className="rounded-md border bg-slate-50 p-3">
                  <p className="text-2xl font-semibold">{fmt(resumo.setores_criados)}</p>
                  <p className="text-xs text-slate-600">setores criados</p>
                </div>
                <div className="col-span-2 sm:col-span-4 flex items-center gap-2 text-xs text-slate-600">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  Vínculos de conta (usuario_id) e credenciais preservados em todos os registros
                  atualizados.
                </div>
              </div>
              {resumo.erros.length > 0 && (
                <div>
                  <p className="text-sm font-medium">Observações</p>
                  <ul className="list-disc space-y-1 pl-5 text-xs text-slate-600" role="list">
                    {resumo.erros.map((x, i) => (
                      <li key={i}>{x.motivo}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
