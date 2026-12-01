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

  const onArquivo = async (conteudo: string, formato: 'csv' | 'html', nome: string) => {
    setResumo(null)
    setOcupado(true)
    setProgresso(30)
    setEtapa(
      formato === 'html'
        ? 'Convertendo o HTML para CSV e importando o cadastro…'
        : 'Importando o cadastro…',
    )
    try {
      const r = await importarTextoNoServidor(conteudo, formato)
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
          Anexe o arquivo exportado do dbcadastro (.html ou .csv). O sistema converte, atualiza o
          cadastro sozinho e preserva vínculos de conta e senhas — nunca apaga registros.
        </p>
      </div>

      <AnexoArquivo
        titulo="Update automático do cadastro"
        descricao="Um clique: converte o HTML e importa, mostrando o resumo (atualizados, novos, ignorados, erros)."
        textoBotao="Anexar arquivo e importar"
        onArquivo={onArquivo}
        progresso={progresso}
        etapa={etapa}
        ocupado={ocupado}
      />

      {resumo && <ResumoImportacaoCard resumo={resumo} />}
    </div>
  )
}
