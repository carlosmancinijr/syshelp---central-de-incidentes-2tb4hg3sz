import { useRef, useState } from 'react'
import pb from '@/lib/pocketbase/client'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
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

// Lê o arquivo como texto (UTF-8; BOM entra junto, o servidor tira).
export async function lerArquivoTexto(arquivo: File): Promise<string> {
  return arquivo.text()
}

// Envia a(s) página(s) HTML para o servidor importar (update automático).
export async function importarTextoNoServidor(paginas: string[]) {
  return pb.send('/backend/v1/importar-servidores', {
    method: 'POST',
    body: { html: paginas },
  }) as Promise<ResumoImportacao>
}

export const FORMATOS_ACEITOS = '.html,.htm'
export const MAX_ARQUIVOS = 10

interface Props {
  titulo: string
  descricao: string
  textoBotao: string
  onArquivos: (arquivos: { conteudo: string; nome: string }[]) => Promise<void>
  progresso: number
  etapa: string
  ocupado: boolean
}

export function AnexoArquivo({
  titulo,
  descricao,
  textoBotao,
  onArquivos,
  progresso,
  etapa,
  ocupado,
}: Props) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [arrastando, setArrastando] = useState(false)
  const { toast } = useToast()

  const processar = async (arquivos: File[]) => {
    if (ocupado || arquivos.length === 0) return
    const invalidos = arquivos.filter(
      (f) => !(f.name.toLowerCase().endsWith('.html') || f.name.toLowerCase().endsWith('.htm')),
    )
    if (invalidos.length > 0) {
      toast({
        title: 'Formato não suportado',
        description:
          invalidos.length === 1
            ? `"${invalidos[0].name}" não é um .html. Anexe a exportação do dbcadastro.`
            : `${invalidos.length} arquivo(s) não são .html. Anexe a exportação do dbcadastro.`,
        variant: 'destructive',
        duration: 8000,
      })
      return
    }
    if (arquivos.length > MAX_ARQUIVOS) {
      toast({
        title: 'Muitos arquivos',
        description: `Máximo de ${MAX_ARQUIVOS} páginas por importação (recebidos ${arquivos.length}). Anexe em grupos menores.`,
        variant: 'destructive',
        duration: 10000,
      })
      return
    }
    try {
      const lidos: { conteudo: string; nome: string }[] = []
      for (const f of arquivos) {
        const conteudo = await lerArquivoTexto(f)
        if (conteudo.slice(0, 2) === 'PK') {
          throw new Error(
            `"${f.name}" parece ser uma planilha XLSX: salve-o como HTML e tente de novo.`,
          )
        }
        lidos.push({ conteudo, nome: f.name })
      }
      await onArquivos(lidos)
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
            const fs = Array.from(e.dataTransfer.files || [])
            if (fs.length) void processar(fs)
          }}
        >
          <UploadCloud className="h-8 w-8 text-muted-foreground" aria-hidden />
          <span className="text-sm font-medium">
            Arraste os arquivos aqui ou clique para escolher
          </span>
          <span className="text-xs text-muted-foreground">
            Aceita até {MAX_ARQUIVOS} páginas .html de uma vez — a exportação do dbcadastro (XLSX
            não é aceito)
          </span>
          <input
            ref={inputRef}
            type="file"
            multiple
            className="sr-only"
            accept={FORMATOS_ACEITOS}
            aria-label={`Anexar até ${MAX_ARQUIVOS} arquivos .html do cadastro exportado do dbcadastro`}
            disabled={ocupado}
            onChange={(e) => {
              const fs = Array.from(e.target.files || [])
              if (fs.length) void processar(fs)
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
        <CardDescription>
          {resumo.linhas_lidas} linha(s) lida(s) do conjunto de páginas importado
        </CardDescription>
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
