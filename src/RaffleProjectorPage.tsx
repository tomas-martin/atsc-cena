import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft, CheckCircle2, Dices, Eye, EyeOff, Gift,
  Maximize2, Minimize2, RefreshCw, SlidersHorizontal,
  Sparkles, Ticket, Trophy, Users, Volume2, VolumeX
} from 'lucide-react'
import { supabase } from './lib/supabase'
import ClubLogo from './ClubLogo'
import { CATEGORIES } from './types'
import {
  type OrderRowForRaffle,
  type TicketRowForRaffle,
  type PhysicalRaffleConfig,
  type RafflePrize,
  type RaffleParticipant,
  type WinnerRecord,
  type RaffleRoleFilter,
  type RemoteDrawCommand,
  type RemoteRaffleControl,
  RAFFLE_CHANNEL_NAME,
  STORAGE_KEYS,
  loadPhysicalConfig,
  savePhysicalConfig,
  loadPrizes,
  savePrizes,
  loadWinnersHistory,
  saveWinnersHistory,
  loadActivePrizeId,
  saveActivePrizeId,
  loadRemoteControl,
  fetchPrizesFromSupabase,
  fetchRaffleStateFromSupabase,
  fetchRemoteControlTickFromSupabase,
  buildTicketNumberMap,
  buildRaffleParticipants,
  filterRaffleParticipants,
  playRaffleTickSound,
  playRaffleFanfareSound,
  triggerRaffleConfetti,
} from './lib/raffle'
import './sorteo.css'

export default function RaffleProjectorPage({
  onBackToAdmin,
  logoUrl,
}: {
  onBackToAdmin?: () => void
  logoUrl?: string | null
}) {
  const clubLogo = logoUrl || (import.meta.env.VITE_CLUB_LOGO_URL as string) || null

  // Sesión compartida con AdminPage
  const [signedIn, setSignedIn] = useState<boolean>(() => {
    try {
      const saved = localStorage.getItem('atsc_admin_session_v2')
      return !!saved
    } catch {
      return false
    }
  })
  const [usernameInput, setUsernameInput] = useState('')
  const [passwordInput, setPasswordInput] = useState('')
  const [authError, setAuthError] = useState('')

  // Datos desde Supabase
  const [orders, setOrders] = useState<OrderRowForRaffle[]>([])
  const [tickets, setTickets] = useState<TicketRowForRaffle[]>([])
  const [loadingData, setLoadingData] = useState(false)

  // Estado sincronizado desde el celular (/admin)
  const [physicalConfig, setPhysicalConfig] = useState<PhysicalRaffleConfig>(loadPhysicalConfig)
  const [prizes, setPrizes] = useState<RafflePrize[]>(loadPrizes)
  const [winnersHistory, setWinnersHistory] = useState<WinnerRecord[]>(loadWinnersHistory)
  const [selectedPrizeId, setSelectedPrizeId] = useState<string | null>(loadActivePrizeId)
  const [customPrizeName, setCustomPrizeName] = useState('')

  // Filtros sincronizados desde el celular
  const [selectedCategories, setSelectedCategories] = useState<string[]>(() => loadRemoteControl().selectedCategories || [])
  const [roleFilter, setRoleFilter] = useState<RaffleRoleFilter>(() => loadRemoteControl().roleFilter || 'acompanante')
  const [checkedInOnly, setCheckedInOnly] = useState<boolean>(() => loadRemoteControl().checkedInOnly ?? true)
  const [excludePreviousWinners, setExcludePreviousWinners] = useState<boolean>(() => loadRemoteControl().excludePreviousWinners ?? true)

  // UI del Proyector (limpia por defecto, sin mostrar armado de filtros)
  const [showEmergencyControls, setShowEmergencyControls] = useState(false)
  const [pureProjectorMode, setPureProjectorMode] = useState(false)
  const [soundEnabled, setSoundEnabled] = useState(true)
  const [isFullscreen, setIsFullscreen] = useState(false)

  // Animación del sorteo
  const [isRolling, setIsRolling] = useState(false)
  const [rollingNumber, setRollingNumber] = useState('???')
  const [rollingAttendee, setRollingAttendee] = useState('')
  const [rollingCategory, setRollingCategory] = useState('')
  const [currentWinner, setCurrentWinner] = useState<RaffleParticipant | null>(null)
  const confettiCanvasRef = useRef<HTMLCanvasElement | null>(null)

  const executedCommandIdRef = useRef<string | null>(loadRemoteControl().drawCommand?.commandId || null)
  const lastClearWinnerIdRef = useRef<string | null>(loadRemoteControl().clearWinnerId || null)
  const lastRemotePrizeIdRef = useRef<string | null>(loadActivePrizeId())
  const hasHydratedRemoteOnceRef = useRef<boolean>(false)
  const lastRemoteUpdatedAtRef = useRef<string | null>(null)

  // Verificar sesión Supabase si no hay localStorage
  useEffect(() => {
    if (signedIn || !supabase) return
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) setSignedIn(true)
    })
  }, [signedIn])

  // Participantes y estadísticas
  const ticketNumberMap = useMemo(() => buildTicketNumberMap(tickets), [tickets])

  const raffleParticipants = useMemo(
    () => buildRaffleParticipants(tickets, orders, physicalConfig, ticketNumberMap),
    [tickets, orders, physicalConfig, ticketNumberMap]
  )

  const raffleParticipantsRef = useRef<RaffleParticipant[]>(raffleParticipants)
  useEffect(() => {
    raffleParticipantsRef.current = raffleParticipants
  }, [raffleParticipants])

  const eligibleParticipants = useMemo(
    () =>
      filterRaffleParticipants(raffleParticipants, {
        selectedCategories,
        roleFilter,
        checkedInOnly,
        excludePreviousWinners,
        winnersHistory,
      }),
    [raffleParticipants, selectedCategories, roleFilter, checkedInOnly, excludePreviousWinners, winnersHistory]
  )

  const eligibleParticipantsRef = useRef<RaffleParticipant[]>(eligibleParticipants)
  useEffect(() => {
    eligibleParticipantsRef.current = eligibleParticipants
  }, [eligibleParticipants])

  const soundEnabledRef = useRef(soundEnabled)
  useEffect(() => {
    soundEnabledRef.current = soundEnabled
  }, [soundEnabled])

  // Ejecutar animación visual aterrizando en un ganador específico (ordenado desde el celular o local)
  const runSpinAnimationToWinner = (winnerCandidate: RaffleParticipant) => {
    setIsRolling(true)
    setCurrentWinner(null)

    const pool =
      eligibleParticipantsRef.current.length > 0
        ? eligibleParticipantsRef.current
        : raffleParticipantsRef.current.length > 0
        ? raffleParticipantsRef.current
        : [winnerCandidate]

    let currentStep = 0
    const totalSteps = 32
    let intervalTime = 38

    function step() {
      const randIndex = Math.floor(Math.random() * pool.length)
      const p = pool[randIndex]
      setRollingNumber(p.role === 'jugador' ? '⚽ JUGADOR' : p.ticketNumber)
      setRollingAttendee(p.displayName || p.ticket.attendee_name)
      setRollingCategory(p.isPhysical ? 'Talonario Físico' : (p.category || 'General'))
      playRaffleTickSound(soundEnabledRef.current)

      currentStep++
      if (currentStep < totalSteps) {
        if (currentStep > totalSteps * 0.65) {
          intervalTime += 22
        } else if (currentStep > totalSteps * 0.35) {
          intervalTime += 7
        }
        setTimeout(step, intervalTime)
      } else {
        setRollingNumber(
          winnerCandidate.role === 'jugador' ? '⚽ JUGADOR' : winnerCandidate.ticketNumber
        )
        setRollingAttendee(winnerCandidate.displayName || winnerCandidate.ticket.attendee_name)
        setRollingCategory(
          winnerCandidate.isPhysical ? 'Talonario Físico' : (winnerCandidate.category || 'General')
        )
        setCurrentWinner(winnerCandidate)
        setIsRolling(false)
        playRaffleFanfareSound(soundEnabledRef.current)
        triggerRaffleConfetti(confettiCanvasRef.current)
      }
    }

    setTimeout(step, intervalTime)
  }

  // Aplicar control remoto recibido desde el celular (/admin)
  const applyRemoteControl = (ctrl: RemoteRaffleControl | null | undefined) => {
    if (!ctrl) return
    setSelectedCategories(ctrl.selectedCategories || [])
    setRoleFilter(ctrl.roleFilter || 'acompanante')
    setCheckedInOnly(ctrl.checkedInOnly ?? true)
    setExcludePreviousWinners(ctrl.excludePreviousWinners ?? true)
    const cmd: RemoteDrawCommand | null | undefined = ctrl.drawCommand
    const hasNewDrawCommand = !!(cmd && cmd.commandId && cmd.commandId !== executedCommandIdRef.current)

    if (ctrl.activePrizeId !== undefined) {
      if (
        hasHydratedRemoteOnceRef.current &&
        ctrl.activePrizeId !== lastRemotePrizeIdRef.current &&
        !hasNewDrawCommand
      ) {
        setCurrentWinner(null)
        setRollingNumber('???')
        setRollingAttendee('')
        setRollingCategory('')
      }
      lastRemotePrizeIdRef.current = ctrl.activePrizeId
      setSelectedPrizeId(ctrl.activePrizeId)
      saveActivePrizeId(ctrl.activePrizeId, false)
    }
    setCustomPrizeName(ctrl.customPrizeName || '')

    if (ctrl.clearWinnerId && ctrl.clearWinnerId !== lastClearWinnerIdRef.current) {
      lastClearWinnerIdRef.current = ctrl.clearWinnerId
      setCurrentWinner(null)
      setRollingNumber('???')
      setRollingAttendee('')
      setRollingCategory('')
    }

    if (!hasHydratedRemoteOnceRef.current) {
      hasHydratedRemoteOnceRef.current = true
      if (cmd?.commandId) {
        executedCommandIdRef.current = cmd.commandId
      }
      return
    }

    if (cmd && cmd.commandId && cmd.commandId !== executedCommandIdRef.current) {
      executedCommandIdRef.current = cmd.commandId
      const target: RaffleParticipant =
        raffleParticipantsRef.current.find(p => p.ticket.id === cmd.winnerTicketId) || {
          ticket: {
            id: cmd.winnerTicketId,
            order_id: 'remote',
            attendee_name: cmd.winnerDisplayName || 'Ganador',
            qr_token: cmd.winnerTicketId,
            status: 'used',
            created_at: new Date().toISOString(),
          },
          ticketNumber: cmd.winnerTicketNumber || '---',
          isCheckedIn: true,
          isPhysical: !!cmd.winnerIsPhysical,
          role: cmd.winnerRole || 'acompanante',
          category: cmd.winnerCategory || cmd.categoryName || 'General',
          displayName: cmd.winnerDisplayName || 'Ganador',
        }
      runSpinAnimationToWinner(target)
    }
  }

  // Cargar tickets y orders (cada 12s)
  async function loadTicketsAndOrders() {
    if (!supabase) return
    setLoadingData(true)
    try {
      const [ordersRes, ticketsRes] = await Promise.all([
        supabase.from('orders').select('*').order('created_at', { ascending: false }),
        supabase.from('tickets').select('*').order('created_at', { ascending: false }),
      ])
      if (!ordersRes.error && ordersRes.data) {
        setOrders(ordersRes.data as OrderRowForRaffle[])
      }
      if (!ticketsRes.error && ticketsRes.data) {
        setTickets(ticketsRes.data as TicketRowForRaffle[])
      }
    } catch (err) {
      console.warn('Error cargando entradas:', err)
    } finally {
      setLoadingData(false)
    }
  }

  // Carga inicial completa de premios y estado
  async function loadFullRemoteState() {
    if (!supabase) return
    const [remotePrizes, remoteState] = await Promise.all([
      fetchPrizesFromSupabase(),
      fetchRaffleStateFromSupabase(),
    ])
    if (remotePrizes !== null) {
      setPrizes(remotePrizes)
      savePrizes(remotePrizes, false)
    }
    if (remoteState) {
      if (remoteState.physicalConfig) {
        setPhysicalConfig(remoteState.physicalConfig)
        savePhysicalConfig(remoteState.physicalConfig, false)
      }
      if (remoteState.winnersHistory) {
        setWinnersHistory(remoteState.winnersHistory)
        saveWinnersHistory(remoteState.winnersHistory, false)
      }
      if (remoteState.remoteControl) {
        applyRemoteControl(remoteState.remoteControl)
      } else if (remoteState.activePrizeId !== undefined) {
        setSelectedPrizeId(remoteState.activePrizeId)
      }
    }
  }

  // Polling ultra-liviano (cada 2.5s): solo consulta updated_at + remote_control (~200 bytes)
  // y únicamente descarga premios/historial cuando hubo un cambio real.
  async function pollRemoteState() {
    if (!supabase) return
    const tick = await fetchRemoteControlTickFromSupabase()
    if (!tick) return

    if (tick.updatedAt && tick.updatedAt === lastRemoteUpdatedAtRef.current) {
      return
    }
    lastRemoteUpdatedAtRef.current = tick.updatedAt

    if (tick.remoteControl) {
      applyRemoteControl(tick.remoteControl)
    } else if (tick.activePrizeId !== undefined) {
      setSelectedPrizeId(tick.activePrizeId)
    }

    // Solo traer el resto si hubo un cambio real en Supabase
    void loadFullRemoteState()
  }

  useEffect(() => {
    if (!signedIn) return
    void loadTicketsAndOrders()
    void loadFullRemoteState()

    const fastInterval = setInterval(() => {
      void pollRemoteState()
    }, 2500)
    const slowInterval = setInterval(() => {
      void loadTicketsAndOrders()
    }, 30000)

    return () => {
      clearInterval(fastInterval)
      clearInterval(slowInterval)
    }
  }, [signedIn])

  // Sincronización instantánea en el mismo navegador (BroadcastChannel + storage)
  useEffect(() => {
    const syncLocal = () => {
      setPhysicalConfig(loadPhysicalConfig())
      setPrizes(loadPrizes())
      setWinnersHistory(loadWinnersHistory())
      applyRemoteControl(loadRemoteControl())
    }

    const handleStorage = (e: StorageEvent) => {
      if (
        e.key === STORAGE_KEYS.PHYSICAL_CONFIG ||
        e.key === STORAGE_KEYS.PRIZES ||
        e.key === STORAGE_KEYS.WINNERS_HISTORY ||
        e.key === STORAGE_KEYS.ACTIVE_PRIZE_ID ||
        e.key === STORAGE_KEYS.REMOTE_CONTROL
      ) {
        syncLocal()
      }
    }

    let channel: BroadcastChannel | null = null
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(RAFFLE_CHANNEL_NAME)
      channel.onmessage = () => syncLocal()
    }

    window.addEventListener('storage', handleStorage)
    return () => {
      window.removeEventListener('storage', handleStorage)
      channel?.close()
    }
  }, [])

  // Listener de fullscreen
  useEffect(() => {
    const onFsChange = () => setIsFullscreen(!!document.fullscreenElement)
    document.addEventListener('fullscreenchange', onFsChange)
    return () => document.removeEventListener('fullscreenchange', onFsChange)
  }, [])

  const toggleFullscreen = () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {})
    } else {
      document.exitFullscreen?.().catch(() => {})
    }
  }

  // Premio activo
  const activePrize = useMemo(() => {
    if (prizes.length === 0) return null
    if (selectedPrizeId) {
      const found = prizes.find(p => p.id === selectedPrizeId)
      if (found) return found
    }
    return prizes.find(p => !p.drawn) || prizes[0]
  }, [prizes, selectedPrizeId])

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = { all: raffleParticipants.length, fisica: 0, 'Sin Categoría': 0 }
    for (const cat of CATEGORIES) counts[cat] = 0
    raffleParticipants.forEach(p => {
      if (roleFilter === 'acompanante' && p.role !== 'acompanante') return
      if (roleFilter === 'jugador' && p.role !== 'jugador') return
      if (checkedInOnly && !p.isCheckedIn) return
      const key = p.isPhysical ? 'fisica' : (p.category || 'Sin Categoría')
      counts[key] = (counts[key] || 0) + 1
    })
    return counts
  }, [raffleParticipants, roleFilter, checkedInOnly])

  const toggleCategory = (cat: string) => {
    setSelectedCategories(prev =>
      prev.includes(cat) ? prev.filter(c => c !== cat) : [...prev, cat]
    )
  }

  // Sorteo manual de emergencia (solo si se abren los controles locales)
  const startLocalDraw = () => {
    if (isRolling || eligibleParticipants.length === 0) return
    const chosenIndex = Math.floor(Math.random() * eligibleParticipants.length)
    const winnerCandidate = eligibleParticipants[chosenIndex]
    runSpinAnimationToWinner(winnerCandidate)
  }

  const handleLogin = (e: React.FormEvent) => {
    e.preventDefault()
    const u = usernameInput.trim().toLowerCase()
    const p = passwordInput.trim()

    const isSuperUser =
      (u === 'admin' || u === 'subcomision' || u === 'superuser' || u === 'talleres') &&
      (p === 'talleres2026' || p === 'atsc2026' || p === 'admin2026')
    const isStaffUser =
      (u === 'puerta' || u === 'control' || u === 'staff') &&
      (p === 'puerta2026' || p === 'puerta' || p === 'control' || p === 'staff' || p === 'atsc2026')

    if (isSuperUser || isStaffUser) {
      const role = isSuperUser ? 'superuser' : 'staff'
      localStorage.setItem(
        'atsc_admin_session_v2',
        JSON.stringify({
          role,
          username: isSuperUser ? 'Super Administrador' : 'Control de Puerta',
          timestamp: Date.now(),
        })
      )
      setSignedIn(true)
      setAuthError('')
    } else {
      setAuthError('Usuario o contraseña incorrectos.')
    }
  }

  if (!signedIn) {
    return (
      <div className="sorteo-projector-shell" style={{ justifyContent: 'center', alignItems: 'center', padding: '24px' }}>
        <div className="proj-prize-banner" style={{ maxWidth: '420px', width: '100%', flexDirection: 'column', alignItems: 'stretch' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <ClubLogo url={clubLogo} className="projector-brand-logo" />
            <div>
              <span style={{ fontSize: '11px', color: '#fbbf24', fontWeight: 800, letterSpacing: '1px' }}>
                PROYECTOR DE SORTEO
              </span>
              <h2 style={{ margin: 0, fontFamily: 'Oswald, sans-serif', fontSize: '24px' }}>
                Andes Talleres 2026
              </h2>
            </div>
          </div>
          <p style={{ margin: 0, fontSize: '13px', color: '#94a3b8' }}>
            Ingresá con tus credenciales de administración para conectar esta pantalla al sorteo en vivo.
          </p>
          <form onSubmit={handleLogin} style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <input
              type="text"
              placeholder="Usuario (ej: admin)"
              value={usernameInput}
              onChange={e => setUsernameInput(e.target.value)}
              className="proj-prize-select"
              style={{ padding: '11px 14px', fontSize: '14px' }}
              required
            />
            <input
              type="password"
              placeholder="Contraseña"
              value={passwordInput}
              onChange={e => setPasswordInput(e.target.value)}
              className="proj-prize-select"
              style={{ padding: '11px 14px', fontSize: '14px' }}
              required
            />
            {authError && (
              <div style={{ color: '#fda4af', fontSize: '13px', fontWeight: 600 }}>{authError}</div>
            )}
            <button type="submit" className="proj-btn-draw" style={{ fontSize: '17px', padding: '12px 20px', justifyContent: 'center' }}>
              Conectar Proyector
            </button>
          </form>
          {onBackToAdmin && (
            <button type="button" className="proj-btn" onClick={onBackToAdmin} style={{ justifyContent: 'center' }}>
              <ArrowLeft size={15} /> Volver
            </button>
          )}
        </div>
      </div>
    )
  }

  const displayPrizeTitle =
    customPrizeName.trim() || activePrize?.title || `Gran Sorteo Cena 2026`

  return (
    <div className="sorteo-projector-shell">
      <canvas ref={confettiCanvasRef} className="sorteo-confetti-canvas" />

      {/* Botón flotante para salir de Modo Proyector Puro */}
      {pureProjectorMode && (
        <button
          type="button"
          className="proj-btn proj-restore-floating"
          onClick={() => setPureProjectorMode(false)}
          title="Mostrar barra superior"
        >
          <Eye size={16} />
        </button>
      )}

      {/* Header compacto (sin filtros visibles) */}
      {!pureProjectorMode && (
        <header className="projector-header">
          <div className="projector-brand">
            <ClubLogo url={clubLogo} className="projector-brand-logo" />
            <div className="projector-brand-titles">
              <span>Andes Talleres Sport Club · Cena 2026</span>
              <h1>Gran Sorteo en Vivo</h1>
            </div>
          </div>

          <div className="projector-header-actions">
            <button
              type="button"
              className="proj-btn"
              onClick={() => setPureProjectorMode(true)}
              title="Ocultar barra superior para proyección limpia"
            >
              <EyeOff size={15} /> Modo Proyector
            </button>

            <button
              type="button"
              className="proj-btn"
              onClick={() => setSoundEnabled(s => !s)}
              title="Activar/desactivar sonido"
            >
              {soundEnabled ? <Volume2 size={15} /> : <VolumeX size={15} />}
            </button>

            <button
              type="button"
              className="proj-btn"
              onClick={toggleFullscreen}
              title="Pantalla completa"
            >
              {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>

            <button
              type="button"
              className={`proj-btn proj-btn-ghost ${showEmergencyControls ? 'active' : ''}`}
              onClick={() => setShowEmergencyControls(s => !s)}
              title="Controles locales de respaldo (normalmente se controla desde el celular)"
            >
              <SlidersHorizontal size={14} />
            </button>

            {onBackToAdmin && (
              <button type="button" className="proj-btn proj-btn-ghost" onClick={onBackToAdmin} title="Volver al Admin">
                <ArrowLeft size={14} />
              </button>
            )}
          </div>
        </header>
      )}

      {/* Controles locales ocultos por defecto (solo emergencia) */}
      {!pureProjectorMode && showEmergencyControls && (
        <section className="projector-controls-panel">
          <div className="proj-controls-row">
            <div className="proj-control-block" style={{ flex: 2 }}>
              <div className="proj-control-label">
                <Sparkles size={13} color="#fbbf24" />
                Controles locales de respaldo (se sincronizan automáticamente con tu celular):
              </div>
              <div className="proj-chips-wrap">
                <button
                  type="button"
                  className={`proj-chip ${selectedCategories.length === 0 ? 'active' : ''}`}
                  onClick={() => setSelectedCategories([])}
                  disabled={isRolling}
                >
                  🌐 Todas <span className="proj-chip-count">{categoryCounts.all}</span>
                </button>
                {CATEGORIES.map(cat => (
                  <button
                    key={cat}
                    type="button"
                    className={`proj-chip ${selectedCategories.includes(cat) ? 'active' : ''}`}
                    onClick={() => toggleCategory(cat)}
                    disabled={isRolling}
                  >
                    {cat} <span className="proj-chip-count">{categoryCounts[cat] || 0}</span>
                  </button>
                ))}
                {physicalConfig.soldCount > 0 && (
                  <button
                    type="button"
                    className={`proj-chip ${selectedCategories.includes('fisica') ? 'active' : ''}`}
                    onClick={() => toggleCategory('fisica')}
                    disabled={isRolling}
                  >
                    🎟️ Talonario Físico <span className="proj-chip-count">{physicalConfig.soldCount}</span>
                  </button>
                )}
              </div>
            </div>

            <div className="proj-control-block" style={{ flex: 1 }}>
              <div className="proj-control-label">
                <Users size={13} color="#00d2b4" /> Participan:
              </div>
              <div className="proj-chips-wrap">
                <button
                  type="button"
                  className={`proj-chip ${roleFilter === 'acompanante' ? 'role-active' : ''}`}
                  onClick={() => setRoleFilter('acompanante')}
                  disabled={isRolling}
                >
                  🎟️ Acompañantes
                </button>
                <button
                  type="button"
                  className={`proj-chip ${roleFilter === 'jugador' ? 'role-active' : ''}`}
                  onClick={() => setRoleFilter('jugador')}
                  disabled={isRolling}
                >
                  ⚽ Jugadores
                </button>
                <button
                  type="button"
                  className={`proj-chip ${roleFilter === 'all' ? 'role-active' : ''}`}
                  onClick={() => setRoleFilter('all')}
                  disabled={isRolling}
                >
                  👥 Todos
                </button>
                <button
                  type="button"
                  className={`proj-chip ${checkedInOnly ? 'active' : ''}`}
                  onClick={() => setCheckedInOnly(v => !v)}
                  disabled={isRolling}
                >
                  <CheckCircle2 size={12} /> {checkedInOnly ? 'Solo Presentes' : 'Todos'}
                </button>
                <button
                  type="button"
                  className="proj-btn"
                  onClick={() => void loadTicketsAndOrders()}
                  disabled={loadingData}
                >
                  <RefreshCw size={13} className={loadingData ? 'spinner' : ''} /> Refrescar
                </button>
                <button
                  type="button"
                  className="proj-btn-draw"
                  style={{ fontSize: '15px', padding: '8px 16px' }}
                  onClick={startLocalDraw}
                  disabled={isRolling || eligibleParticipants.length === 0}
                >
                  <Dices size={16} /> Sortear desde acá
                </button>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Escenario Principal (sorteo arriba, premio debajo) */}
      <main className="projector-main">
        {/* Arena Central Gigante (ARRIBA) */}
        <section
          className={`proj-arena-card ${isRolling ? 'is-rolling' : ''} ${currentWinner && !isRolling ? 'has-winner' : ''}`}
        >
          <div className="proj-stage-status">
            {isRolling
              ? '⚡ SORTEANDO EN VIVO ⚡'
              : currentWinner
              ? '🏆 ¡TENEMOS GANADOR! 🏆'
              : '¡ATENTOS AL SORTEO!'}
          </div>

          <div
            className={`proj-drum-number ${
              currentWinner && !isRolling ? 'winner-glow' : ''
            } ${
              rollingNumber.startsWith('⚽') || (!isRolling && currentWinner?.role === 'jugador')
                ? 'player-style'
                : ''
            }`}
          >
            {isRolling
              ? rollingNumber.startsWith('⚽')
                ? rollingNumber
                : `#${rollingNumber}`
              : currentWinner
              ? currentWinner.role === 'jugador'
                ? '⚽ JUGADOR'
                : `#${currentWinner.ticketNumber}`
              : '#???'}
          </div>

          <div className="proj-drum-name">
            {isRolling
              ? rollingAttendee || '...'
              : currentWinner
              ? currentWinner.displayName || currentWinner.ticket.attendee_name
              : 'Preparando el próximo premio'}
          </div>

          <div className="proj-drum-meta">
            {isRolling && rollingCategory && (
              <span className="proj-meta-pill cat">{rollingCategory}</span>
            )}
            {!isRolling && currentWinner && (
              <>
                <span
                  className={`proj-meta-pill ${
                    currentWinner.isPhysical
                      ? 'role-physical'
                      : currentWinner.role === 'jugador'
                      ? 'role-player'
                      : ''
                  }`}
                >
                  {currentWinner.isPhysical
                    ? '🎟️ Talonario Físico (Presentar boleto en mano)'
                    : currentWinner.role === 'jugador'
                    ? '⚽ Jugador Oficial'
                    : `🎟️ Acompañante · Entrada N° ${currentWinner.ticketNumber}`}
                </span>
                {!currentWinner.isPhysical && (
                  <span className="proj-meta-pill cat">
                    {currentWinner.category || 'General'}
                  </span>
                )}
              </>
            )}
          </div>
        </section>

        {/* Banner del Premio en Juego (DEBAJO) */}
        <section className="proj-prize-banner">
          <div className="proj-prize-image-frame">
            {!customPrizeName.trim() && activePrize?.imageUrl ? (
              <img src={activePrize.imageUrl} alt={activePrize.title} />
            ) : (
              <div className="proj-prize-placeholder">
                <Trophy size={64} />
              </div>
            )}
          </div>

          <div className="proj-prize-info">
            <span className="proj-prize-tag">
              <Gift size={14} /> Premio en Juego
            </span>
            <h2 className="proj-prize-title">{displayPrizeTitle}</h2>
            {!customPrizeName.trim() && activePrize?.description && (
              <p className="proj-prize-desc">{activePrize.description}</p>
            )}
          </div>
        </section>
      </main>

      {/* Tira inferior de últimos ganadores */}
      {winnersHistory.length > 0 && (
        <footer className="projector-winners-strip">
          <div className="proj-winners-label">
            <Trophy size={16} /> Últimos Ganadores ({winnersHistory.length}):
          </div>
          {winnersHistory.slice(0, 8).map(w => (
            <div key={w.id} className="proj-winner-chip">
              <Ticket size={14} color="#fbbf24" />
              <strong>{w.prizeName}:</strong>
              <span>
                {w.participant.role === 'jugador' ? '⚽ Jugador' : `#${w.participant.ticketNumber}`} ·{' '}
                {w.participant.displayName || w.participant.ticket.attendee_name}
              </span>
              <small>({w.categoryName || 'General'})</small>
            </div>
          ))}
        </footer>
      )}
    </div>
  )
}
