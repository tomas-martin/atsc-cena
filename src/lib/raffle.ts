import { CATEGORIES } from '../types'
import { supabase } from './supabase'

export interface OrderRowForRaffle {
  id: string
  buyer_full_name: string
  buyer_dni: string
  buyer_email: string
  buyer_phone: string
  quantity: number
  unit_price_ars?: number
  total_ars: number
  payment_method: string
  status: string
  created_at: string
  paid_at?: string
}

export interface TicketRowForRaffle {
  id: string
  ticket_number?: number | null
  order_id: string
  attendee_name: string
  qr_token: string
  status: 'valid' | 'used' | 'cancelled'
  checked_in_at?: string
  created_at: string
}

export type RaffleRoleFilter = 'acompanante' | 'jugador' | 'all'

export interface PhysicalRaffleConfig {
  startNumber: number
  endNumber: number
  soldCount: number
}

export interface RafflePrize {
  id: string
  title: string
  description?: string
  imageUrl?: string
  defaultCategories?: string[] // [] o undefined = todas las categorías
  defaultRole?: RaffleRoleFilter
  drawn?: boolean
  winnerName?: string
  winnerTicket?: string
  createdAt: number
}

export interface RaffleParticipant {
  ticket: TicketRowForRaffle
  ticketNumber: string
  order?: OrderRowForRaffle
  isCheckedIn: boolean
  isPhysical?: boolean
  role?: 'jugador' | 'acompanante' | 'menor'
  category?: string
  displayName?: string
}

export interface WinnerRecord {
  id: string
  timestamp: number
  prizeId?: string
  prizeName: string
  prizeImageUrl?: string
  participant: RaffleParticipant
  categoryName?: string
}

export interface RemoteDrawCommand {
  commandId: string
  timestamp: number
  winnerTicketId: string
  winnerTicketNumber?: string
  winnerDisplayName?: string
  winnerRole?: 'jugador' | 'acompanante' | 'menor'
  winnerCategory?: string
  winnerIsPhysical?: boolean
  prizeId?: string
  prizeName: string
  prizeImageUrl?: string
  categoryName?: string
}

export interface RemoteRaffleControl {
  selectedCategories: string[] // [] = todas
  roleFilter: RaffleRoleFilter
  checkedInOnly: boolean
  excludePreviousWinners: boolean
  activePrizeId: string | null
  customPrizeName: string
  drawCommand?: RemoteDrawCommand | null
  clearWinnerId?: string | null
}

export const DEFAULT_REMOTE_CONTROL: RemoteRaffleControl = {
  selectedCategories: [],
  roleFilter: 'acompanante',
  checkedInOnly: true,
  excludePreviousWinners: true,
  activePrizeId: null,
  customPrizeName: '',
  drawCommand: null,
  clearWinnerId: null,
}

export const STORAGE_KEYS = {
  PHYSICAL_CONFIG: 'atsc_physical_raffle_v1',
  WINNERS_HISTORY: 'atsc_raffle_winners_v1',
  PRIZES: 'atsc_raffle_prizes_v1',
  ACTIVE_PRIZE_ID: 'atsc_raffle_active_prize_v1',
  REMOTE_CONTROL: 'atsc_raffle_remote_control_v1',
} as const

export const RAFFLE_CHANNEL_NAME = 'atsc_raffle_sync_v1'

export function broadcastRaffleSync(type: 'prizes' | 'physical' | 'winners' | 'active_prize' | 'remote_control' | 'all') {
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(RAFFLE_CHANNEL_NAME)
      ch.postMessage({ type, timestamp: Date.now() })
      ch.close()
    }
  } catch {}
}

export function loadPhysicalConfig(): PhysicalRaffleConfig {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.PHYSICAL_CONFIG)
    if (saved) return JSON.parse(saved)
  } catch {}
  return { startNumber: 1000, endNumber: 1100, soldCount: 0 }
}

export function savePhysicalConfig(config: PhysicalRaffleConfig, broadcast = true) {
  try {
    localStorage.setItem(STORAGE_KEYS.PHYSICAL_CONFIG, JSON.stringify(config))
    if (broadcast) broadcastRaffleSync('physical')
  } catch {}
}

export function loadPrizes(): RafflePrize[] {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.PRIZES)
    if (saved) return JSON.parse(saved)
  } catch {}
  return []
}

export function savePrizes(prizes: RafflePrize[], broadcast = true) {
  try {
    localStorage.setItem(STORAGE_KEYS.PRIZES, JSON.stringify(prizes))
    if (broadcast) broadcastRaffleSync('prizes')
  } catch {}
}

export function loadWinnersHistory(): WinnerRecord[] {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.WINNERS_HISTORY)
    if (saved) return JSON.parse(saved)
  } catch {}
  return []
}

export function saveWinnersHistory(winners: WinnerRecord[], broadcast = true) {
  try {
    localStorage.setItem(STORAGE_KEYS.WINNERS_HISTORY, JSON.stringify(winners))
    if (broadcast) broadcastRaffleSync('winners')
  } catch {}
}

export function loadActivePrizeId(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEYS.ACTIVE_PRIZE_ID)
  } catch {}
  return null
}

export function saveActivePrizeId(prizeId: string | null, broadcast = true) {
  try {
    if (prizeId) {
      localStorage.setItem(STORAGE_KEYS.ACTIVE_PRIZE_ID, prizeId)
    } else {
      localStorage.removeItem(STORAGE_KEYS.ACTIVE_PRIZE_ID)
    }
    if (broadcast) broadcastRaffleSync('active_prize')
  } catch {}
}

export function loadRemoteControl(): RemoteRaffleControl {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.REMOTE_CONTROL)
    if (saved) return { ...DEFAULT_REMOTE_CONTROL, ...JSON.parse(saved) }
  } catch {}
  return { ...DEFAULT_REMOTE_CONTROL }
}

export function saveRemoteControl(control: RemoteRaffleControl) {
  try {
    localStorage.setItem(STORAGE_KEYS.REMOTE_CONTROL, JSON.stringify(control))
    broadcastRaffleSync('remote_control')
  } catch {}
}

/**
 * Comprime una imagen subida por el usuario a Data URL (JPEG/WebP <= 800px)
 * para guardarla liviana en localStorage / estado sin saturar la cuota.
 */
export function compressPrizeImage(file: File, maxWidth = 800, maxHeight = 600): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('No se pudo leer el archivo de imagen.'))
    reader.onload = () => {
      const img = new Image()
      img.onerror = () => reject(new Error('El archivo seleccionado no es una imagen válida.'))
      img.onload = () => {
        let { width, height } = img
        if (width > maxWidth || height > maxHeight) {
          const ratio = Math.min(maxWidth / width, maxHeight / height)
          width = Math.round(width * ratio)
          height = Math.round(height * ratio)
        }
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(reader.result as string)
          return
        }
        ctx.drawImage(img, 0, 0, width, height)
        const compressed = canvas.toDataURL('image/jpeg', 0.82)
        resolve(compressed)
      }
      img.src = reader.result as string
    }
    reader.readAsDataURL(file)
  })
}

// Determinar si una entrada es de jugador, profe o menor (no tiene número de acompañante)
export function isPlayerTicket(ticket: { attendee_name?: string; ticket_number?: number | null }): boolean {
  return (
    ticket.ticket_number == null ||
    ticket.ticket_number <= 0 ||
    /jugador|profe|profesor/i.test(ticket.attendee_name || '') ||
    /menor/i.test(ticket.attendee_name || '')
  )
}

export function buildTicketNumberMap(tickets: TicketRowForRaffle[]): Map<string, string> {
  const companionTickets = tickets.filter(t => !isPlayerTicket(t))
  const sorted = [...companionTickets].sort((a, b) => {
    if (a.ticket_number && b.ticket_number && a.ticket_number !== b.ticket_number) {
      return a.ticket_number - b.ticket_number
    }
    return new Date(a.created_at).getTime() - new Date(b.created_at).getTime()
  })

  const map = new Map<string, string>()
  sorted.forEach((t, index) => {
    const num = t.ticket_number && t.ticket_number > 0 ? t.ticket_number : index + 1
    map.set(t.id, String(num).padStart(3, '0'))
  })
  return map
}

export function getTicketDisplayNumberFromMap(
  ticket: { id: string; attendee_name?: string; ticket_number?: number | null },
  ticketNumberMap: Map<string, string>,
  fallbackIndex?: number
): string | null {
  if (isPlayerTicket(ticket)) return null
  if (ticket.ticket_number && ticket.ticket_number > 0) {
    return String(ticket.ticket_number).padStart(3, '0')
  }
  const mapped = ticketNumberMap.get(ticket.id)
  if (mapped) return mapped
  if (fallbackIndex !== undefined) {
    return String(fallbackIndex + 1).padStart(3, '0')
  }
  return null
}

export function parseTicketInfo(ticket: { attendee_name?: string; ticket_number?: number | null }) {
  const raw = (ticket.attendee_name || '').trim()

  let role: 'jugador' | 'acompanante' | 'menor' = 'acompanante'
  if (/menor/i.test(raw)) {
    role = 'menor'
  } else if (/jugador|profe|profesor/i.test(raw) || ticket.ticket_number === 0 || ticket.ticket_number == null) {
    role = 'jugador'
  }

  let category = 'Sin Categoría'
  for (const cat of CATEGORIES) {
    const reg = new RegExp(`(^|\\(|·|\\s)${cat}(\\)|\\s|$)`, 'i')
    if (reg.test(raw)) {
      category = cat
      break
    }
  }

  let cleanName = raw.replace(/\s*\([^)]*\)\s*$/, '').trim()
  if (!cleanName) cleanName = raw

  return { raw, cleanName, role, category }
}

export function buildRaffleParticipants(
  tickets: TicketRowForRaffle[],
  orders: OrderRowForRaffle[],
  physicalConfig: PhysicalRaffleConfig,
  ticketNumberMap?: Map<string, string>
): RaffleParticipant[] {
  const map = ticketNumberMap || buildTicketNumberMap(tickets)
  const orderMap = new Map(orders.map(o => [o.id, o]))
  const validOnlineTickets = tickets.filter(t => t.status !== 'cancelled')
  const onlineList: RaffleParticipant[] = []

  validOnlineTickets.forEach(ticket => {
    const parsed = parseTicketInfo(ticket)
    if (parsed.role === 'menor') return

    const isPlayer = parsed.role === 'jugador'
    const ticketNumber = isPlayer
      ? 'JUGADOR'
      : getTicketDisplayNumberFromMap(ticket, map) || '---'
    const order = orderMap.get(ticket.order_id)
    const isCheckedIn = ticket.status === 'used' || !!ticket.checked_in_at

    onlineList.push({
      ticket,
      ticketNumber,
      order,
      isCheckedIn,
      isPhysical: false,
      role: parsed.role,
      category: parsed.category,
      displayName: parsed.cleanName,
    })
  })

  const physicalList: RaffleParticipant[] = []
  const totalPhysicalToInclude = Math.min(
    Math.max(0, physicalConfig.soldCount),
    Math.max(0, physicalConfig.endNumber - physicalConfig.startNumber + 1)
  )

  for (let i = 0; i < totalPhysicalToInclude; i++) {
    const num = physicalConfig.startNumber + i
    const numStr = String(num)
    physicalList.push({
      ticket: {
        id: `physical-${num}`,
        ticket_number: num,
        attendee_name: `Talonario Físico N° ${numStr}`,
        qr_token: `physical-${num}`,
        status: 'used',
        created_at: new Date().toISOString(),
        order_id: 'fisica',
      },
      ticketNumber: numStr,
      order: undefined,
      isCheckedIn: true,
      isPhysical: true,
      role: 'acompanante',
      category: 'Talonario Físico',
      displayName: `Talonario Físico N° ${numStr}`,
    })
  }

  return [...onlineList, ...physicalList]
}

export function filterRaffleParticipants(
  participants: RaffleParticipant[],
  options: {
    selectedCategories: string[] // [] = todas
    roleFilter: RaffleRoleFilter
    checkedInOnly: boolean
    excludePreviousWinners: boolean
    winnersHistory: WinnerRecord[]
  }
): RaffleParticipant[] {
  const { selectedCategories, roleFilter, checkedInOnly, excludePreviousWinners, winnersHistory } = options

  return participants.filter(p => {
    if (checkedInOnly && !p.isCheckedIn) return false

    if (excludePreviousWinners && winnersHistory.some(w => w.participant.ticket.id === p.ticket.id)) {
      return false
    }

    if (roleFilter === 'acompanante' && p.role !== 'acompanante') return false
    if (roleFilter === 'jugador' && p.role !== 'jugador') return false

    if (selectedCategories.length > 0) {
      const catKey = p.isPhysical ? 'fisica' : (p.category || 'Sin Categoría')
      if (!selectedCategories.includes(catKey)) return false
    }

    return true
  })
}

let sharedAudioCtx: AudioContext | null = null

function getSharedAudioContext(): AudioContext | null {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
    if (!AudioCtx) return null
    if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
      sharedAudioCtx = new AudioCtx()
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume().catch(() => {})
    }
    return sharedAudioCtx
  } catch {
    return null
  }
}

export function playRaffleTickSound(enabled: boolean) {
  if (!enabled) return
  try {
    const ctx = getSharedAudioContext()
    if (!ctx) return
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.type = 'triangle'
    osc.frequency.setValueAtTime(750 + Math.random() * 250, ctx.currentTime)
    gain.gain.setValueAtTime(0.08, ctx.currentTime)
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.04)
    osc.connect(gain)
    gain.connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.05)
  } catch {}
}

export function playRaffleFanfareSound(enabled: boolean) {
  if (!enabled) return
  try {
    const ctx = getSharedAudioContext()
    if (!ctx) return
    const now = ctx.currentTime
    const notes = [523.25, 659.25, 783.99, 1046.5]
    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, now + idx * 0.1)
      gain.gain.setValueAtTime(0, now + idx * 0.1)
      gain.gain.linearRampToValueAtTime(0.18, now + idx * 0.1 + 0.04)
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.1 + 0.8)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now + idx * 0.1)
      osc.stop(now + idx * 0.1 + 0.85)
    })
  } catch {}
}

export function triggerRaffleConfetti(canvas: HTMLCanvasElement | null) {
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  canvas.width = window.innerWidth
  canvas.height = window.innerHeight

  const particles: Array<{
    x: number
    y: number
    vx: number
    vy: number
    size: number
    color: string
    rotation: number
    vRot: number
  }> = []

  const colors = ['#d92736', '#fbbf24', '#ffffff', '#10b981', '#3b82f6']
  for (let i = 0; i < 120; i++) {
    particles.push({
      x: canvas.width * 0.5 + (Math.random() * 340 - 170),
      y: canvas.height * 0.38,
      vx: (Math.random() - 0.5) * 20,
      vy: (Math.random() - 0.95) * 18,
      size: Math.random() * 9 + 5,
      color: colors[Math.floor(Math.random() * colors.length)],
      rotation: Math.random() * 360,
      vRot: (Math.random() - 0.5) * 12,
    })
  }

  const startTime = Date.now()
  function render() {
    if (!ctx || !canvas) return
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    const elapsed = Date.now() - startTime

    particles.forEach(p => {
      p.x += p.vx
      p.y += p.vy
      p.vy += 0.35
      p.rotation += p.vRot

      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate((p.rotation * Math.PI) / 180)
      ctx.fillStyle = p.color
      ctx.fillRect(-p.size / 2, -p.size / 2, p.size, p.size * 0.6)
      ctx.restore()
    })

    if (elapsed < 3800) {
      requestAnimationFrame(render)
    } else {
      ctx.clearRect(0, 0, canvas.width, canvas.height)
    }
  }

  render()
}

// ── Sincronización con Supabase (con fallback automático si aún no se creó la tabla) ──

interface SupabasePrizeRow {
  id: string
  title: string
  description: string | null
  image_url: string | null
  default_categories: string[] | null
  default_role: string | null
  drawn: boolean | null
  winner_name: string | null
  winner_ticket: string | null
  created_at: string
}

export async function fetchPrizesFromSupabase(): Promise<RafflePrize[] | null> {
  if (!supabase) return null
  try {
    const { data, error } = await supabase
      .from('raffle_prizes')
      .select('*')
      .order('created_at', { ascending: true })
    if (error || !data) return null
    return (data as SupabasePrizeRow[]).map(row => ({
      id: row.id,
      title: row.title,
      description: row.description || undefined,
      imageUrl: row.image_url || undefined,
      defaultCategories: row.default_categories || [],
      defaultRole: (row.default_role as RaffleRoleFilter) || 'acompanante',
      drawn: !!row.drawn,
      winnerName: row.winner_name || undefined,
      winnerTicket: row.winner_ticket || undefined,
      createdAt: new Date(row.created_at).getTime() || Date.now(),
    }))
  } catch {
    return null
  }
}

export async function upsertPrizeInSupabase(prize: RafflePrize): Promise<boolean> {
  if (!supabase) return false
  try {
    const { error } = await supabase.from('raffle_prizes').upsert(
      {
        id: prize.id,
        title: prize.title,
        description: prize.description || null,
        image_url: prize.imageUrl || null,
        default_categories: prize.defaultCategories || [],
        default_role: prize.defaultRole || 'acompanante',
        drawn: !!prize.drawn,
        winner_name: prize.winnerName || null,
        winner_ticket: prize.winnerTicket || null,
        created_at: new Date(prize.createdAt || Date.now()).toISOString(),
      },
      { onConflict: 'id' }
    )
    return !error
  } catch {
    return false
  }
}

export async function deletePrizeFromSupabase(id: string): Promise<boolean> {
  if (!supabase) return false
  try {
    const { error } = await supabase.from('raffle_prizes').delete().eq('id', id)
    return !error
  } catch {
    return false
  }
}

export async function fetchRemoteControlTickFromSupabase(): Promise<{
  updatedAt: string | null
  activePrizeId: string | null
  remoteControl: RemoteRaffleControl | null
} | null> {
  if (!supabase) return null
  try {
    const { data, error } = await supabase
      .from('raffle_state')
      .select('updated_at, active_prize_id, remote_control')
      .eq('id', 'default')
      .maybeSingle()
    if (error || !data) return null
    return {
      updatedAt: data.updated_at || null,
      activePrizeId: data.active_prize_id ?? null,
      remoteControl:
        data.remote_control && typeof data.remote_control === 'object'
          ? { ...DEFAULT_REMOTE_CONTROL, ...data.remote_control }
          : null,
    }
  } catch {
    return null
  }
}

export async function fetchRaffleStateFromSupabase(): Promise<{
  physicalConfig?: PhysicalRaffleConfig
  winnersHistory?: WinnerRecord[]
  activePrizeId?: string | null
  remoteControl?: RemoteRaffleControl | null
} | null> {
  if (!supabase) return null
  try {
    const { data, error } = await supabase
      .from('raffle_state')
      .select('*')
      .eq('id', 'default')
      .maybeSingle()
    if (error || !data) return null
    return {
      physicalConfig: data.physical_config || undefined,
      winnersHistory: Array.isArray(data.winners_history) ? data.winners_history : undefined,
      activePrizeId: data.active_prize_id ?? null,
      remoteControl: data.remote_control && typeof data.remote_control === 'object'
        ? { ...DEFAULT_REMOTE_CONTROL, ...data.remote_control }
        : null,
    }
  } catch {
    return null
  }
}

export async function saveRaffleStateToSupabase(patch: {
  physicalConfig?: PhysicalRaffleConfig
  winnersHistory?: WinnerRecord[]
  activePrizeId?: string | null
  remoteControl?: RemoteRaffleControl
}): Promise<boolean> {
  if (!supabase) return false
  try {
    const payload: Record<string, unknown> = {
      id: 'default',
      updated_at: new Date().toISOString(),
    }
    if (patch.physicalConfig !== undefined) payload.physical_config = patch.physicalConfig
    if (patch.winnersHistory !== undefined) payload.winners_history = patch.winnersHistory
    if (patch.activePrizeId !== undefined) payload.active_prize_id = patch.activePrizeId
    if (patch.remoteControl !== undefined) payload.remote_control = patch.remoteControl

    const timeoutPromise = new Promise<{ error: Error }>((resolve) =>
      setTimeout(() => resolve({ error: new Error('Timeout al guardar estado') }), 5000)
    )
    const { error } = await Promise.race([
      supabase.from('raffle_state').upsert(payload, { onConflict: 'id' }),
      timeoutPromise,
    ])
    if (error && patch.remoteControl !== undefined) {
      // Fallback si la columna remote_control todavía no fue agregada en Supabase
      const { remote_control: _ignored, ...withoutRemote } = payload
      if (Object.keys(withoutRemote).length > 2) {
        const retry = await supabase.from('raffle_state').upsert(withoutRemote, { onConflict: 'id' })
        return !retry.error
      }
    }
    return !error
  } catch {
    return false
  }
}
