import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft, CheckCircle2, ChevronLeft, ChevronRight, Dices,
  Eye, EyeOff, Gift, Maximize2, Minimize2, RefreshCw, RotateCcw,
  SlidersHorizontal, Sparkles, Ticket, Trophy, Users, Volume2, VolumeX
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
  fetchPrizesFromSupabase,
  upsertPrizeInSupabase,
  fetchRaffleStateFromSupabase,
  saveRaffleStateToSupabase,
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

  // Estado sincronizado con Admin
  const [physicalConfig, setPhysicalConfig] = useState<PhysicalRaffleConfig>(loadPhysicalConfig)
  const [prizes, setPrizes] = useState<RafflePrize[]>(loadPrizes)
  const [winnersHistory, setWinnersHistory] = useState<WinnerRecord[]>(loadWinnersHistory)
  const [selectedPrizeId, setSelectedPrizeId] = useState<string | null>(loadActivePrizeId)
  const [customPrizeName, setCustomPrizeName] = useState('')

  // Controles de filtro del sorteo (multi-categoría y rol)
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]) // [] = todas
  const [roleFilter, setRoleFilter] = useState<RaffleRoleFilter>('acompanante')
  const [checkedInOnly, setCheckedInOnly] = useState(true)
  const [excludePreviousWinners, setExcludePreviousWinners] = useState(true)

  // UI del Proyector
  const [showControls, setShowControls] = useState(true)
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

  // Verificar sesión Supabase si no hay localStorage
  useEffect(() => {
    if (signedIn || !supabase) return
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (session?.user) setSignedIn(true)
    })
  }, [signedIn])

  async function loadSupabaseData() {
    if (!supabase) return
    setLoadingData(true)
    try {
      const [ordersRes, ticketsRes, remotePrizes, remoteState] = await Promise.all([
        supabase.from('orders').select('*').order('created_at', { ascending: false }),
        supabase.from('tickets').select('*').order('created_at', { ascending: false }),
        fetchPrizesFromSupabase(),
        fetchRaffleStateFromSupabase(),
      ])
      if (!ordersRes.error && ordersRes.data) {
        setOrders(ordersRes.data as OrderRowForRaffle[])
      }
      if (!ticketsRes.error && ticketsRes.data) {
        setTickets(ticketsRes.data as TicketRowForRaffle[])
      }
      if (remotePrizes !== null) {
        setPrizes(remotePrizes)
        savePrizes(remotePrizes)
      }
      if (remoteState) {
        if (remoteState.physicalConfig) {
          setPhysicalConfig(remoteState.physicalConfig)
          savePhysicalConfig(remoteState.physicalConfig)
        }
        if (remoteState.winnersHistory) {
          setWinnersHistory(remoteState.winnersHistory)
          saveWinnersHistory(remoteState.winnersHistory)
        }
        if (remoteState.activePrizeId !== undefined && remoteState.activePrizeId !== null) {
          setSelectedPrizeId(remoteState.activePrizeId)
          saveActivePrizeId(remoteState.activePrizeId)
        }
      }
    } catch (err) {
      console.warn('Error cargando datos de sorteo:', err)
    } finally {
      setLoadingData(false)
    }
  }

  useEffect(() => {
    if (!signedIn) return
    void loadSupabaseData()
    const interval = setInterval(() => {
      void loadSupabaseData()
    }, 15000)
    return () => clearInterval(interval)
  }, [signedIn])

  // Sincronización en tiempo real entre pestañas (/admin <-> /sorteo)
  useEffect(() => {
    const syncAll = () => {
      setPhysicalConfig(loadPhysicalConfig())
      setPrizes(loadPrizes())
      setWinnersHistory(loadWinnersHistory())
      const nextPrizeId = loadActivePrizeId()
      if (nextPrizeId !== undefined) setSelectedPrizeId(nextPrizeId)
    }

    const handleStorage = (e: StorageEvent) => {
      if (
        e.key === STORAGE_KEYS.PHYSICAL_CONFIG ||
        e.key === STORAGE_KEYS.PRIZES ||
        e.key === STORAGE_KEYS.WINNERS_HISTORY ||
        e.key === STORAGE_KEYS.ACTIVE_PRIZE_ID
      ) {
        syncAll()
      }
    }

    let channel: BroadcastChannel | null = null
    if (typeof BroadcastChannel !== 'undefined') {
      channel = new BroadcastChannel(RAFFLE_CHANNEL_NAME)
      channel.onmessage = () => syncAll()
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

  // Aplicar preset del premio cuando cambia selectedPrizeId
  const selectPrize = (prize: RafflePrize) => {
    setSelectedPrizeId(prize.id)
    saveActivePrizeId(prize.id)
    if (prize.defaultCategories && prize.defaultCategories.length > 0) {
      setSelectedCategories(prize.defaultCategories)
    } else if (prize.defaultCategories && prize.defaultCategories.length === 0) {
      setSelectedCategories([])
    }
    if (prize.defaultRole) {
      setRoleFilter(prize.defaultRole)
    }
  }

  const cyclePrize = (dir: -1 | 1) => {
    if (prizes.length === 0) return
    const idx = activePrize ? prizes.findIndex(p => p.id === activePrize.id) : 0
    const nextIdx = (idx + dir + prizes.length) % prizes.length
    selectPrize(prizes[nextIdx])
  }

  // Participantes y estadísticas
  const ticketNumberMap = useMemo(() => buildTicketNumberMap(tickets), [tickets])

  const raffleParticipants = useMemo(
    () => buildRaffleParticipants(tickets, orders, physicalConfig, ticketNumberMap),
    [tickets, orders, physicalConfig, ticketNumberMap]
  )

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

  const toggleCategory = (cat: string) => {
    setSelectedCategories(prev =>
      prev.includes(cat) ? prev.filter(c => c !== cat) : [...prev, cat]
    )
  }

  // Ejecutar Sorteo
  const startDraw = () => {
    if (isRolling || eligibleParticipants.length === 0) return

    setIsRolling(true)
    setCurrentWinner(null)

    const chosenIndex = Math.floor(Math.random() * eligibleParticipants.length)
    const winnerCandidate = eligibleParticipants[chosenIndex]

    let currentStep = 0
    const totalSteps = 32
    let intervalTime = 38

    function step() {
      const randIndex = Math.floor(Math.random() * eligibleParticipants.length)
      const p = eligibleParticipants[randIndex]
      setRollingNumber(p.role === 'jugador' ? '⚽ JUGADOR' : p.ticketNumber)
      setRollingAttendee(p.displayName || p.ticket.attendee_name)
      setRollingCategory(p.isPhysical ? 'Talonario Físico' : (p.category || 'General'))
      playRaffleTickSound(soundEnabled)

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
        playRaffleFanfareSound(soundEnabled)
        triggerRaffleConfetti(confettiCanvasRef.current)

        const prizeTitle =
          customPrizeName.trim() ||
          activePrize?.title ||
          `Premio #${winnersHistory.length + 1}`

        const newRecord: WinnerRecord = {
          id:
            typeof crypto !== 'undefined' && crypto.randomUUID
              ? crypto.randomUUID()
              : String(Date.now()),
          timestamp: Date.now(),
          prizeId: activePrize?.id,
          prizeName: prizeTitle,
          prizeImageUrl: activePrize?.imageUrl,
          participant: winnerCandidate,
          categoryName: winnerCandidate.isPhysical
            ? 'Talonario Físico'
            : winnerCandidate.category || 'Sin Categoría',
        }

        const updatedWinners = [newRecord, ...winnersHistory]
        setWinnersHistory(updatedWinners)
        saveWinnersHistory(updatedWinners)
        void saveRaffleStateToSupabase({ winnersHistory: updatedWinners })

        // Marcar premio como sorteado si correspondía a un premio cargado
        if (!customPrizeName.trim() && activePrize) {
          const updatedPrize: RafflePrize = {
            ...activePrize,
            drawn: true,
            winnerName: winnerCandidate.displayName || winnerCandidate.ticket.attendee_name,
            winnerTicket:
              winnerCandidate.role === 'jugador'
                ? '⚽ JUGADOR'
                : `#${winnerCandidate.ticketNumber}`,
          }
          const updatedPrizes = prizes.map(pr =>
            pr.id === activePrize.id ? updatedPrize : pr
          )
          setPrizes(updatedPrizes)
          savePrizes(updatedPrizes)
          void upsertPrizeInSupabase(updatedPrize)
        }
      }
    }

    setTimeout(step, intervalTime)
  }

  // Atajo de teclado: Barra espaciadora para sortear
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!signedIn) return
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.code === 'Space' && !isRolling && eligibleParticipants.length > 0) {
        e.preventDefault()
        startDraw()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  })

  const handleDiscardWinner = () => {
    if (!currentWinner) return
    const updatedWinners = winnersHistory.filter(
      w => w.participant.ticket.id !== currentWinner.ticket.id
    )
    setWinnersHistory(updatedWinners)
    saveWinnersHistory(updatedWinners)
    void saveRaffleStateToSupabase({ winnersHistory: updatedWinners })

    if (activePrize && activePrize.drawn) {
      const resetPrize: RafflePrize = {
        ...activePrize,
        drawn: false,
        winnerName: undefined,
        winnerTicket: undefined,
      }
      const updatedPrizes = prizes.map(pr => (pr.id === activePrize.id ? resetPrize : pr))
      setPrizes(updatedPrizes)
      savePrizes(updatedPrizes)
      void upsertPrizeInSupabase(resetPrize)
    }

    setCurrentWinner(null)
    setRollingNumber('???')
    setRollingAttendee('')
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
        <div className="proj-prize-card" style={{ maxWidth: '420px', width: '100%' }}>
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
            Ingresá con tus credenciales de administración para abrir la pantalla de sorteo en vivo.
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
              Ingresar al Sorteo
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

  const activeCategoryLabel =
    selectedCategories.length === 0
      ? 'Todas las Categorías'
      : selectedCategories.map(c => (c === 'fisica' ? 'Talonario Físico' : c)).join(' + ')

  const activeRoleLabel =
    roleFilter === 'acompanante'
      ? 'Solo Acompañantes'
      : roleFilter === 'jugador'
      ? 'Solo Jugadores'
      : 'Jugadores y Acompañantes'

  const displayPrizeTitle =
    customPrizeName.trim() || activePrize?.title || `Premio #${winnersHistory.length + 1}`

  return (
    <div className="sorteo-projector-shell">
      <canvas ref={confettiCanvasRef} className="sorteo-confetti-canvas" />

      {/* Botón flotante para salir de Modo Proyector Puro */}
      {pureProjectorMode && (
        <button
          type="button"
          className="proj-btn proj-restore-floating"
          onClick={() => setPureProjectorMode(false)}
          title="Mostrar controles del operador"
        >
          <Eye size={16} /> Mostrar Controles
        </button>
      )}

      {/* Header */}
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
            <div className="proj-pill-stat">
              <span>🎰 En el bombo: {eligibleParticipants.length}</span>
            </div>

            <button
              type="button"
              className={`proj-btn ${showControls ? 'active' : ''}`}
              onClick={() => setShowControls(s => !s)}
            >
              <SlidersHorizontal size={15} />
              {showControls ? 'Ocultar Filtros' : 'Filtros y Premios'}
            </button>

            <button
              type="button"
              className="proj-btn"
              onClick={() => setPureProjectorMode(true)}
              title="Ocultar barra superior y filtros para proyectar limpio"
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
              onClick={() => void loadSupabaseData()}
              disabled={loadingData}
              title="Actualizar ingresos desde puerta"
            >
              <RefreshCw size={15} className={loadingData ? 'spinner' : ''} />
            </button>

            <button
              type="button"
              className="proj-btn"
              onClick={toggleFullscreen}
              title="Pantalla completa"
            >
              {isFullscreen ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            </button>

            {onBackToAdmin && (
              <button type="button" className="proj-btn" onClick={onBackToAdmin}>
                <ArrowLeft size={15} /> Admin
              </button>
            )}
          </div>
        </header>
      )}

      {/* Panel de Filtros Multi-Categoría, Rol y Premio */}
      {!pureProjectorMode && showControls && (
        <section className="projector-controls-panel">
          <div className="proj-controls-row">
            {/* Multi-selección de Categorías */}
            <div className="proj-control-block" style={{ flex: 2 }}>
              <div className="proj-control-label">
                <Sparkles size={13} color="#fbbf24" />
                Categorías (podés elegir una, varias o todas):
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
                {CATEGORIES.map(cat => {
                  const cnt = categoryCounts[cat] || 0
                  const isSel = selectedCategories.includes(cat)
                  return (
                    <button
                      key={cat}
                      type="button"
                      className={`proj-chip ${isSel ? 'active' : ''}`}
                      onClick={() => toggleCategory(cat)}
                      disabled={isRolling}
                    >
                      {cat} <span className="proj-chip-count">{cnt}</span>
                    </button>
                  )
                })}
                {physicalConfig.soldCount > 0 && (
                  <button
                    type="button"
                    className={`proj-chip ${selectedCategories.includes('fisica') ? 'active' : ''}`}
                    onClick={() => toggleCategory('fisica')}
                    disabled={isRolling}
                  >
                    🎟️ Talonario Físico{' '}
                    <span className="proj-chip-count">{physicalConfig.soldCount}</span>
                  </button>
                )}
              </div>
            </div>

            {/* Tipo de Participante + Opciones */}
            <div className="proj-control-block" style={{ flex: 1 }}>
              <div className="proj-control-label">
                <Users size={13} color="#00d2b4" />
                Participan en este sorteo:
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
                  👥 Jugadores y Acompañantes
                </button>
              </div>

              <div className="proj-chips-wrap" style={{ marginTop: '4px' }}>
                <button
                  type="button"
                  className={`proj-chip ${checkedInOnly ? 'active' : ''}`}
                  onClick={() => setCheckedInOnly(v => !v)}
                  disabled={isRolling}
                >
                  <CheckCircle2 size={12} />
                  {checkedInOnly ? 'Solo Presentes (En Puerta)' : 'Todos los Inscriptos'}
                </button>
                <button
                  type="button"
                  className={`proj-chip ${excludePreviousWinners ? 'active' : ''}`}
                  onClick={() => setExcludePreviousWinners(v => !v)}
                  disabled={isRolling}
                >
                  {excludePreviousWinners ? 'Sin repetir ganadores' : 'Permitir repetir'}
                </button>
                <input
                  type="text"
                  placeholder="O escribir premio manual..."
                  value={customPrizeName}
                  onChange={e => setCustomPrizeName(e.target.value)}
                  className="proj-prize-select"
                  style={{ maxWidth: '220px' }}
                  disabled={isRolling}
                />
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Escenario Principal */}
      <main className={`projector-main ${prizes.length === 0 && !customPrizeName.trim() ? 'no-prize-sidebar' : ''}`}>
        {/* Tarjeta del Premio en Juego */}
        {(prizes.length > 0 || customPrizeName.trim()) && (
          <aside className="proj-prize-card">
            <div className="proj-prize-badge-top">
              <span className="proj-prize-tag">
                <Gift size={13} /> Premio en Juego
              </span>
              {activePrize?.drawn && !customPrizeName.trim() && (
                <span style={{ fontSize: '11px', fontWeight: 700, color: '#10b981' }}>
                  ✓ Ya sorteado
                </span>
              )}
            </div>

            <div className="proj-prize-image-frame">
              {!customPrizeName.trim() && activePrize?.imageUrl ? (
                <img src={activePrize.imageUrl} alt={activePrize.title} />
              ) : (
                <div className="proj-prize-placeholder">
                  <Trophy size={74} />
                  <span style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '1px', textTransform: 'uppercase' }}>
                    Sorteo Oficial ATSC
                  </span>
                </div>
              )}
            </div>

            <div>
              <h2 className="proj-prize-title">{displayPrizeTitle}</h2>
              {!customPrizeName.trim() && activePrize?.description && (
                <p className="proj-prize-desc">{activePrize.description}</p>
              )}
            </div>

            {prizes.length > 0 && !pureProjectorMode && (
              <div className="proj-prize-nav">
                <button
                  type="button"
                  className="proj-btn"
                  style={{ padding: '6px 9px' }}
                  onClick={() => cyclePrize(-1)}
                  disabled={isRolling || prizes.length <= 1}
                  title="Premio anterior"
                >
                  <ChevronLeft size={16} />
                </button>

                <select
                  className="proj-prize-select"
                  value={activePrize?.id || ''}
                  onChange={e => {
                    const found = prizes.find(p => p.id === e.target.value)
                    if (found) selectPrize(found)
                  }}
                  disabled={isRolling}
                >
                  {prizes.map((p, idx) => (
                    <option key={p.id} value={p.id}>
                      {p.drawn ? '✓ ' : `${idx + 1}. `}
                      {p.title}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  className="proj-btn"
                  style={{ padding: '6px 9px' }}
                  onClick={() => cyclePrize(1)}
                  disabled={isRolling || prizes.length <= 1}
                  title="Siguiente premio"
                >
                  <ChevronRight size={16} />
                </button>
              </div>
            )}
          </aside>
        )}

        {/* Arena Central de la Ruleta */}
        <section
          className={`proj-arena-card ${isRolling ? 'is-rolling' : ''} ${currentWinner && !isRolling ? 'has-winner' : ''}`}
        >
          <div className="proj-active-filters">
            <span className="proj-filter-badge">
              🏷️ <strong>{activeCategoryLabel}</strong>
            </span>
            <span className="proj-filter-badge">
              👥 <strong>{activeRoleLabel}</strong>
            </span>
            <span className="proj-filter-badge">
              🎰 En el bombo: <strong>{eligibleParticipants.length}</strong>
            </span>
          </div>

          <div className="proj-stage-status">
            {isRolling
              ? '⚡ SORTEANDO EN VIVO ⚡'
              : currentWinner
              ? '🏆 ¡TENEMOS GANADOR! 🏆'
              : 'LISTO PARA SORTEAR'}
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
              : prizes.length === 0 && !customPrizeName.trim()
              ? displayPrizeTitle
              : 'Presioná Sortear para comenzar'}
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

          <div className="proj-draw-actions">
            <button
              type="button"
              className="proj-btn-draw"
              onClick={startDraw}
              disabled={isRolling || eligibleParticipants.length === 0}
            >
              {isRolling ? (
                <>
                  <RefreshCw size={26} className="spinner" /> Sorteando...
                </>
              ) : (
                <>
                  <Dices size={26} /> {currentWinner ? '¡Sortear Otro!' : '¡Sortear Ganador!'}
                </>
              )}
            </button>

            {currentWinner && !isRolling && !pureProjectorMode && (
              <button
                type="button"
                className="proj-btn"
                style={{ padding: '14px 18px' }}
                onClick={handleDiscardWinner}
                title="Descartar si no estaba presente y volver a sortear"
              >
                <RotateCcw size={16} /> Descartar y Re-sortear
              </button>
            )}
          </div>

          {eligibleParticipants.length === 0 && (
            <p style={{ color: '#fda4af', fontSize: '14px', marginTop: '16px', marginBottom: 0 }}>
              No hay participantes disponibles con los filtros actuales. Probá activar "Todos los Inscriptos" o elegir otra categoría.
            </p>
          )}
        </section>
      </main>

      {/* Tira inferior de últimos ganadores */}
      {winnersHistory.length > 0 && (
        <footer className="projector-winners-strip">
          <div className="proj-winners-label">
            <Trophy size={15} /> Últimos Ganadores ({winnersHistory.length}):
          </div>
          {winnersHistory.slice(0, 8).map(w => (
            <div key={w.id} className="proj-winner-chip">
              <Ticket size={13} color="#fbbf24" />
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
