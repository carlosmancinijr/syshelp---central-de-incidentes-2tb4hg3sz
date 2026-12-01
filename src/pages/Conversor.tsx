import { useState } from 'react'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useToast } from '@/components/ui/use-toast'
import { Button } from '@/components/ui/button'
import {
  AnexoArquivo,
  converterHtmlNoServidor,
  type CsvConvertido,
} from '@/components/ImportacaoShared'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableCaption,
} from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Download, FileSpreadsheet } from 'lucide-react'

export default function Conversor() {
  const { toast } = useToast()
  const [convertido, setConvertido] = useState<CsvConvertido | null>(null)
  const [nomeArquivo, setNomeArquivo] = useState('')
  const [progresso, setProgresso] = useState(0)
  const [etapa, setEtapa] = useState('')
  const [ocupado, setOcupado] = useState(false)

  const onArquivo = async (conteudo: string, formato: 'csv' | 'html', nome: string) => {
    if (formato !== 'html') {
      toast({
        title: 'A tela conversor aceita só .html',
        description: 'O fluxo de CSV direto é o da tela de importação.',
        duration: 6000,
      })
      return
    }
    setConvertido(null)
    setNomeArquivo(nome)
    setOcupado(true)
    setProgresso(40)
    setEtapa('Convertendo o HTML para CSV no servidor…')
    try {
      const r = await converterHtmlNoServidor(conteudo)
      setProgresso(100)
      setEtapa('Concluído.')
      setConvertido(r)
    } catch (err) {
      setProgresso(0)
      setEtapa('')
      toast({
        title: `Erro ao converter ${nome}`,
        description: getErrorMessage(err),
        variant: 'destructive',
        duration: 10000,
      })
    } finally {
      setOcupado(false)
    }
  }

  const baixar = () => {
    if (!convertido) return
    const blob = new Blob(['\uFEFF' + convertido.csv], { type: 'text/csv;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = nomeArquivo.replace(/\.html?$/i, '') + '.csv' || 'conversao.csv'
    document.body.appendChild(a)
    a.click()
    a.remove()
    URL.revokeObjectURL(url)
  }

  const previa = convertido
    ? convertido.csv
        .split('\n')
        .slice(0, 6)
        .map((l) => l.split(';'))
    : []

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Conversor HTML → CSV</h1>
        <p className="text-sm text-muted-foreground">
          Anexe o .html exportado do dbcadastro e baixe o CSV convertido — nada é gravado no banco
          aqui. Use para conferir o mapeamento antes de importar em /importar.
        </p>
      </div>

      <AnexoArquivo
        titulo="Converter .html para .csv"
        descricao="Extrai a maior tabela do HTML, mapeia os cabeçalhos das colunas e gera o CSV normalizado (separador ;)."
        textoBotao="Anexar .html e converter"
        onArquivo={onArquivo}
        progresso={progresso}
        etapa={etapa}
        ocupado={ocupado}
      />

      {convertido && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <FileSpreadsheet className="h-5 w-5 text-primary" aria-hidden />
              CSV convertido — {nomeArquivo}
            </CardTitle>
            <CardDescription>
              {convertido.linhas} linha(s) de dados, {convertido.colunas.length} coluna(s)
              identificada(s).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-wrap gap-1.5">
              {convertido.colunas.map((c) => (
                <Badge key={c} variant="secondary">
                  {c || '(vazia)'}
                </Badge>
              ))}
            </div>

            <Table>
              <TableCaption>Prévia das primeiras linhas do CSV gerado</TableCaption>
              <TableHeader>
                <TableRow>
                  {previa[0]?.map((c, i) => (
                    <TableHead key={i}>{c || `coluna ${i + 1}`}</TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {previa.slice(1).map((linha, i) => (
                  <TableRow key={i}>
                    {linha.map((c, j) => (
                      <TableCell key={j}>{c}</TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>

            <Button type="button" onClick={baixar} className="w-full">
              <Download className="h-4 w-4" aria-hidden />
              Baixar CSV convertido
            </Button>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
