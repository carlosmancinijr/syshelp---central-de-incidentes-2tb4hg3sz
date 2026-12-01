/* Rotas do SysHelp. Públicas: /login. O resto exige sessão; telas de gestão,
   só admin; telas de atendimento (Servidores, etc.), técnico e admin. */
import { BrowserRouter, Routes, Route, Outlet } from 'react-router-dom'
import { Toaster } from '@/components/ui/toaster'
import { Toaster as Sonner } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AuthProvider } from '@/lib/auth'
import Layout from '@/components/Layout'
import Protegida, { SomenteAdmin, SomenteEquipe, SomenteDonoOuEquipe } from '@/components/Protegida'
import Login from '@/pages/Login'
import Painel from '@/pages/Painel'
import Chamados from '@/pages/Chamados'
import Historico from '@/pages/Historico'
import Backlog from '@/pages/Backlog'
import ChamadoDetalhe from '@/pages/ChamadoDetalhe'
import NovoChamado from '@/pages/NovoChamado'
import Cadastro from '@/pages/Cadastro'
import Contas from '@/pages/Contas'
import Categorias from '@/pages/Categorias'
import Sla from '@/pages/Sla'
import Importar from '@/pages/Importar'
import Conversor from '@/pages/Conversor'
import NotFound from '@/pages/NotFound'

function ComLayout() {
  return (
    <Layout>
      <Outlet />
    </Layout>
  )
}

const App = () => (
  <AuthProvider>
    <BrowserRouter>
      <TooltipProvider>
        <Toaster />
        <Sonner />
        <Routes>
          <Route path="/login" element={<Login />} />

          <Route
            element={
              <Protegida>
                <ComLayout />
              </Protegida>
            }
          >
            <Route path="/" element={<Painel />} />
            <Route path="/chamados" element={<Chamados />} />
            <Route path="/historico" element={<Historico />} />
            <Route
              path="/backlog"
              element={
                <SomenteEquipe>
                  <Backlog />
                </SomenteEquipe>
              }
            />
            <Route
              path="/chamados/:id"
              element={
                <SomenteDonoOuEquipe>
                  <ChamadoDetalhe />
                </SomenteDonoOuEquipe>
              }
            />
            <Route path="/novo" element={<NovoChamado />} />
            <Route
              path="/cadastro"
              element={
                <SomenteEquipe>
                  <Cadastro />
                </SomenteEquipe>
              }
            />
            <Route
              path="/contas"
              element={
                <SomenteAdmin>
                  <Contas />
                </SomenteAdmin>
              }
            />
            <Route
              path="/categorias"
              element={
                <SomenteAdmin>
                  <Categorias />
                </SomenteAdmin>
              }
            />
            <Route
              path="/sla"
              element={
                <SomenteAdmin>
                  <Sla />
                </SomenteAdmin>
              }
            />
            <Route
              path="/importar"
              element={
                <SomenteAdmin>
                  <Importar />
                </SomenteAdmin>
              }
            />
            <Route
              path="/conversor"
              element={
                <SomenteAdmin>
                  <Conversor />
                </SomenteAdmin>
              }
            />
          </Route>

          <Route path="*" element={<NotFound />} />
        </Routes>
      </TooltipProvider>
    </BrowserRouter>
  </AuthProvider>
)

export default App
