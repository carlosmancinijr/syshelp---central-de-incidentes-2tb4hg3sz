import { Navigate, useLocation } from 'react-router-dom'
import { Link } from 'react-router-dom'
import { useAuth } from '@/lib/auth'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { ShieldAlert } from 'lucide-react'

export default function Protegida({ children }: { children: React.ReactNode }) {
  const { usuario } = useAuth()
  const local = useLocation()
  if (!usuario) return <Navigate to="/login" replace state={{ de: local.pathname }} />
  return <>{children}</>
}

/**
 * Tela de acesso negado: diz o que aconteceu e dá uma saída honesta
 * (voltar ao painel). Usada quando o papel não tem permissão na rota.
 */
export function AcessoNegado() {
  return (
    <Card className="mx-auto max-w-md">
      <CardContent className="flex flex-col items-center gap-3 p-8 text-center">
        <ShieldAlert className="h-8 w-8 text-red-500" aria-hidden />
        <p className="font-medium">Acesso não autorizado</p>
        <p className="text-sm text-slate-500">
          Seu perfil não tem permissão para acessar esta tela. Se você acha que deveria ter acesso,
          fale com o administrador do sistema.
        </p>
        <Button asChild>
          <Link to="/">Voltar ao painel</Link>
        </Button>
      </CardContent>
    </Card>
  )
}

/**
 * Guarda de rota por papel. `papelMinimo`:
 *  - "admin":    só admin;
 *  - "tecnico":  admin OU técnico (o técnico continua no ambiente dele);
 *  - "usuario":  qualquer um logado (padrão).
 * Usuário comum tentando rota de equipe é NEGADO com tela — sem redirecionar
 * em silêncio, para não parecer bug de navegação.
 */
export function Somente({
  children,
  papelMinimo = 'usuario',
}: {
  children: React.ReactNode
  papelMinimo?: 'admin' | 'tecnico' | 'usuario'
}) {
  const { usuario, ehAdmin, podeAtender } = useAuth()
  if (!usuario) return <Navigate to="/login" replace />
  const permitido =
    papelMinimo === 'admin' ? ehAdmin : papelMinimo === 'tecnico' ? podeAtender : true
  if (!permitido) return <AcessoNegado />
  return <>{children}</>
}

/** Compat: guardas que existiam antes (tela só de admin). */
export function SomenteAdmin({ children }: { children: React.ReactNode }) {
  return <Somente papelMinimo="admin">{children}</Somente>
}

/** Guarda para as telas de equipe (técnico e admin). */
export function SomenteEquipe({ children }: { children: React.ReactNode }) {
  return <Somente papelMinimo="tecnico">{children}</Somente>
}
