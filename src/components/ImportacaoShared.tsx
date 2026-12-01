import { useRef, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Progress } from '@/components/ui/progress'
import { useToast } from '@/components/ui/use-toast'
import { Loader2, UploadCloud, FileText, TriangleAlert } from 'lucide-react'

export interface ResumoImportacao {
  linhas_lidas: number
  criados: number
  atualizados: number
  ignorados: number
  setores_criados: number
  erros: { motivo: string; exemplo: string }[]
}

export interface CsvConvertido {
  csv: string
  colunas: string[]
  linhas: number
}

// Lê o arquivo como texto (UTF-8; BOM entra junto, o servidor tira).
export async function lerArquivoTexto(arquivo: File): Promise<string> {
  return arquivo.text()
}

// Envia HTML para o servidor converter em CSV (sem importar).
export async function converterHtmlNoServidor(html: string): Promise<CsvConvertido> {
  return pb.send('/backend/v1/converter-html', {
    method: 'POST',
    body: { html },
  }) as Promise<CsvConvertido>
}

// Envia CSV ou HTML para o servidor importar (update automático).
export async function importarTextoNoServidor(texto: string, formato: 'csv' | 'html') {
  const body = formato === 'html' ? { html: texto } : { csv: texto }
  return pb.send('/backend/v1/importar-servidores', {
    method: 'POST',
    body,
  }) as Promise<ResumoImportacao>
}

// Fluxo do update automático: converte o HTML e importa, num clique só.
export async function importarHtmlFluxo(
  html: string,
  onEtapa: (msg: string, progresso: number) => void,
): Promise<{ resumo: ResumoImportacao; convertido: CsvConvertido }> {
  onEtapa('Importando o cadastro atualizado…', 30)
  // o servidor já aceita HTML direto na importação: converte e importa no
  // mesmo request, sem duplicar o trabalho no navegador
  const resumo = await importarTextoNoServidor(html, 'html')
  onEtapa('Concluído.', 100)
  return { resumo, convertido: null as unknown as CsvConvertido }
}

export const FORMATOS_ACEITOS = '.html,.htm,.csv,.txt'

interface Props {
  titulo: string
  descricao: string
  textoBotao: string
  onArquivo: (conteudo: string, formato: 'csv' | 'html', nome: string) => Promise<void>
  progresso: number
  etapa: string
  ocupado: boolean
}

export function AnexoArquivo({
  titulo,
  descricao,
  textoBotao,
  onArquivo,
  progresso,
  etapa,
  ocupado,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [arrastando, setArrastando] = useState(false)
  const { toast } = useToast()

  const processar = async (arquivo: File) => {
    if (ocupado) return
    const nome = arquivo.name.toLowerCase()
    const ehHtml = nome.endsWith('.html') || nome.endsWith('.htm')
    const ehCsv = nome.endsWith('.csv') || nome.endsWith('.txt')
    if (!ehHtml && !ehCsv) {
      toast({
        title: 'Formato não suportado',
        description: 'Anexe um arquivo .html (exportação do dbcadastro) ou .csv.',
        variant: 'destructive',
        duration: 8000,
      })
      return
    }
    try {
      const conteudo = await lerArquivoTexto(arquivo)
      if (conteudo.slice(0, 2) === 'PK') {
        throw new Error(
          'Este arquivo parece ser uma planilha XLSX: salve-o como HTML ou CSV e tente de novo.',
        )
      }
      await onArquivo(conteudo, ehHtml ? 'html' : 'csv', arquivo.name)
    } catch (err) {
      toast({
        title: 'Não foi possível processar o arquivo',
        description: getErrorMessage(err),
        variant: 'destructive',
        duration: 10000,
      })
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileText className="h-5 w-5 text-primary" aria-hidden />
          {titulo}
        </CardTitle>
        <CardDescription>{descricao}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <label
          className={`flex flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed p-8 text-center cursor-pointer transition-colors ${
            arrastando
              ? 'border-primary bg-primary/5'
              : 'border-muted-foreground/25 hover:border-primary/50'
          }`}
          onDragOver={(e) => {
            e.preventDefault()
            setArrastando(true)
          }}
          onDragLeave={() => setArrastando(false)}
          onDrop={(e) => {
            e.preventDefault()
            setArrastando(false)
            const f = e.dataTransfer.files?.[0]
            if (f) void processar(f)
          }}
        >
          <UploadCloud className="h-8 w-8 text-muted-foreground" aria-hidden />
          <span className="text-sm font-medium">
            Arraste o arquivo aqui ou clique para escolher
          </span>
          <span className="text-xs text-muted-foreground">
            Aceita .html (exportação do dbcadastro) e .csv — XLSX não é aceito
          </span>
          <input
            ref={inputRef}
            type="file"
            className="sr-only"
            accept={FORMATOS_ACEITOS}
            aria-label="Anexar arquivo .html ou .csv do cadastro"
            disabled={ocupado}
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void processar(f)
              e.target.value = ''
            }}
          />
        </label>

        {ocupado && (
          <div className="space-y-2" aria-live="polite">
            <Progress value={progresso} />
            <p className="text-sm text-muted-foreground">{etapa}</p>
            <Button type="button" disabled className="w-full">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
              Processando…
            </Button>
          </div>
        )}

        {!ocupado && (
          <Button type="button" className="w-full" onClick={() => inputRef.current?.click()}>
            <UploadCloud className="h-4 w-4" aria-hidden />
            {textoBotao}
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

export function ResumoImportacaoCard({ resumo }: { resumo: ResumoImportacao }) {
  const totalErros = resumo.erros?.length ?? 0
  return (
    <Card>
      <CardHeader>
        <CardTitle>Resumo da importação</CardTitle>
        <CardDescription>{resumo.linhas_lidas} linha(s) lida(s) do arquivo</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Stat titulo="Atualizados" valor={resumo.atualizados} />
          <Stat titulo="Novos" valor={resumo.criados} />
          <Stat titulo="Ignorados" valor={resumo.ignorados} />
          <Stat titulo="Setores criados" valor={resumo.setores_criados} />
        </div>

        {totalErros > 0 && (
          <Alert variant="destructive">
            <TriangleAlert className="h-4 w-4" aria-hidden />
            <AlertTitle>Erros durante a importação</AlertTitle>
            <AlertDescription>
              <ul className="list-inside list-disc space-y-1">
                {resumo.erros.map((erro, i) => (
                  <li key={i}>{erro.motivo}</li>
                ))}
              </ul>
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  )
}

function Stat({ titulo, valor, alerta }: { titulo: string; valor: number; alerta?: boolean }) {
  return (
    <div
      className={`rounded-lg border p-3 ${alerta ? 'border-destructive/40 bg-destructive/5' : ''}`}
    >
      <p className="text-xs text-muted-foreground">{titulo}</p>
      <p className="text-2xl font-semibold">{valor}</p>
    </div>
  )
}
