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

  const onArquivos = async (arquivos: { conteudo: string; nome: string }[]) => {
    setResumo(null)
    setOcupado(true)
    setProgresso(30)
    setEtapa(
      arquivos.length === 1
        ? 'Convertendo o HTML e importando o cadastro do dbcadastro…'
        : `Convertendo ${arquivos.length} páginas e importando o cadastro do dbcadastro…`,
    )
    try {
      const r = await importarTextoNoServidor(arquivos.map((a) => a.conteudo))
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
        title: `Erro ao importar (lote de ${arquivos.length} página(s))`,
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
          Anexe a exportação do dbcadastro em .html — de 1 até 10 páginas de uma vez. O sistema
          converte, atualiza o cadastro sozinho e preserva vínculos de conta e senhas — nunca apaga
          registros.
        </p>
      </div>

      <AnexoArquivo
        titulo="Update automático do cadastro (arquivos .html do dbcadastro)"
        descricao="Um clique: converte as páginas e importa, mostrando o resumo somado (atualizados, novos, ignorados, setores criados, erros)."
        textoBotao="Anexar .html e importar"
        onArquivos={onArquivos}
        progresso={progresso}
        etapa={etapa}
        ocupado={ocupado}
      />

      {resumo && <ResumoImportacaoCard resumo={resumo} />}
    </div>
  )
}
