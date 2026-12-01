import { useState } from 'react'
import { getErrorMessage } from '@/lib/pocketbase/errors'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { useToast } from '@/components/ui/use-toast'
import {
  AnexoArquivo,
  ResumoImportacaoCard,
  importarTextoNoServidor,
  type ResumoImportacao,
} from '@/components/ImportacaoShared'

export default function Importar() {
  const { toast } = useToast()
  const [resumo, setResumo] = useState<ResumoImportacao | null>(null)
  const [progresso, setProgresso] = useState(0)
  const [etapa, setEtapa] = useState('')
  const [ocupado, setOcupado] = useState(false)

  const onArquivo = async (html: string, nome: string) => {
    setResumo(null)
    setOcupado(true)
    setProgresso(30)
    setEtapa('Convertendo o HTML e importando o cadastro do dbcadastro…')
    try {
      const r = await importarTextoNoServidor(html)
      setProgresso(100)
      setEtapa('Concluído.')
      setResumo(r)
      toast({
        title: 'Importação concluída',
        description: `${r.criados} novo(s), ${r.atualizados} atualizado(s), ${r.ignorados} ignorado(s).`,
      })
    } catch (err) {
      setProgresso(0)
      setEtapa('')
      toast({
        title: `Erro ao importar ${nome}`,
        description: getErrorMessage(err),
        variant: 'destructive',
        duration: 10000,
      })
    } finally {
      setOcupado(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Importar cadastro</h1>
        <p className="text-sm text-muted-foreground">
          Anexe o arquivo exportado do dbcadastro em .html. O sistema converte, atualiza o cadastro
          sozinho e preserva vínculos de conta e senhas — nunca apaga registros.
        </p>
      </div>

      <AnexoArquivo
        titulo="Update automático do cadastro (arquivo .html do dbcadastro)"
        descricao="Um clique: converte o HTML e importa, mostrando o resumo (atualizados, novos, ignorados, setores criados, erros)."
        textoBotao="Anexar .html e importar"
        onArquivo={onArquivo}
        progresso={progresso}
        etapa={etapa}
        ocupado={ocupado}
      />

      {resumo && <ResumoImportacaoCard resumo={resumo} />}
    </div>
  )
}
