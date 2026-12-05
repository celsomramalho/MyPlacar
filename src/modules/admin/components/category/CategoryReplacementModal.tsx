import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, Repeat2, Search, X } from 'lucide-react';
import { searchUserProfiles } from '@infra/firebase/users';
import { getDb } from '@infra/firebase';
import type { CategoryPartnerInfo, EventCategory, TournamentEntry, TournamentEvent } from '@modules/events/types';
import type { UserProfile } from '@modules/auth/types';
import { requiresPartnerDetails } from '@modules/events/domain/registration/engine/partnerRequirements';

interface Props {
  event: TournamentEvent;
  category: EventCategory;
  categoryEntries: TournamentEntry[];
  onClose: () => void;
  onConfirm: (outgoing: TournamentEntry, incomingProfile: UserProfile & { categoryPartners?: Record<string, CategoryPartnerInfo> }) => Promise<void>;
}

type IncomingProfile = UserProfile & { categoryPartners?: Record<string, CategoryPartnerInfo> };

const sameAthlete = (left: Partial<TournamentEntry>, right: Partial<UserProfile>) =>
  Boolean(
    (left.email && right.email && left.email.toLowerCase().trim() === right.email.toLowerCase().trim()) ||
    (left.pin && right.pin && left.pin.toUpperCase().trim() === right.pin.toUpperCase().trim()),
  );

export const CategoryReplacementModal: React.FC<Props> = ({ event, category, categoryEntries, onClose, onConfirm }) => {
  const [outgoingKey, setOutgoingKey] = useState('');
  const [search, setSearch] = useState('');
  const [profiles, setProfiles] = useState<UserProfile[]>([]);
  const [selectedProfile, setSelectedProfile] = useState<IncomingProfile | null>(null);
  const [partnerName, setPartnerName] = useState('');
  const [partnerEmail, setPartnerEmail] = useState('');
  const [partnerPhone, setPartnerPhone] = useState('');
  const [isSearching, setIsSearching] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState('');

  const activeCategoryEntries = useMemo(
    () => categoryEntries.filter((entry) => !entry.disabled && entry.paymentStatus !== 'Cancelado'),
    [categoryEntries],
  );
  const outgoing = activeCategoryEntries.find((entry) => `${entry.email}|${entry.pin}` === outgoingKey);
  const needsPartnerDetails = requiresPartnerDetails(event.teamDrawType, [category], [category.id]);
  const outgoingPair = event.pairs?.find((pair) => pair.categoryId === category.id && [pair.p1, pair.p2].some((member) =>
    Boolean((outgoing?.email && member.email && outgoing.email.toLowerCase().trim() === member.email.toLowerCase().trim()) ||
      (outgoing?.pin && member.pin && outgoing.pin.toUpperCase().trim() === member.pin.toUpperCase().trim())),
  ));
  const futureMatchesAffected = (event.matches || []).filter((match) => {
    const isWaitingForCourt = match.status === 'waiting' || (match.status === 'live' && !match.court?.trim());
    if (match.categoryId !== category.id || !isWaitingForCourt) return false;
    const pairIds = new Set(outgoingPair ? [outgoingPair.id] : []);
    const members = [match.pair1?.p1, match.pair1?.p2, match.pair2?.p1, match.pair2?.p2];
    return pairIds.has(match.pair1Id || '') || pairIds.has(match.pair2Id || '') || members.some((member) => Boolean(member && outgoing && (
      (outgoing.email && member.email && outgoing.email.toLowerCase().trim() === member.email.toLowerCase().trim()) ||
      (outgoing.pin && member.pin && outgoing.pin.toUpperCase().trim() === member.pin.toUpperCase().trim())
    )));
  }).length;

  useEffect(() => {
    const term = search.trim();
    if (term.length < 3) {
      setProfiles([]);
      setIsSearching(false);
      return;
    }
    let cancelled = false;
    setIsSearching(true);
    const timeoutId = window.setTimeout(async () => {
      const db = getDb();
      if (!db) {
        if (!cancelled) setIsSearching(false);
        return;
      }
      const results = await searchUserProfiles(db, term);
      if (!cancelled) {
        const activeCandidates = results.filter((profile) => {
          if (!profile.email || !profile.pin || !profile.name) return false;
          const inCategory = activeCategoryEntries.some((entry) => sameAthlete(entry, profile));
          return !inCategory && (!outgoing?.gender || profile.gender === outgoing.gender);
        });
        setProfiles(activeCandidates.slice(0, 12));
        setIsSearching(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [search, outgoing, activeCategoryEntries]);

  const confirm = async (profileToSave: IncomingProfile | null = selectedProfile) => {
    if (!outgoing || !profileToSave) return;
    setError('');
    setIsSaving(true);
    try {
      await onConfirm(outgoing, profileToSave);
    } catch (confirmError) {
      setError(confirmError instanceof Error ? confirmError.message : 'Não foi possível concluir a substituição.');
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/55 p-3 sm:p-5" role="presentation" onMouseDown={(eventMouse) => {
      if (eventMouse.target === eventMouse.currentTarget && !isSaving) onClose();
    }}>
      <section className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-3xl border border-slate-200 bg-white shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="category-replacement-title">
        <header className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-100 bg-white p-5">
          <div>
            <h2 id="category-replacement-title" className="text-lg font-black text-slate-900">Substituir atleta</h2>
            <p className="mt-1 text-xs font-semibold text-slate-500">Categoria: {category.name}. Os resultados concluídos serão preservados.</p>
          </div>
          <button type="button" disabled={isSaving} onClick={onClose} className="rounded-xl bg-slate-100 p-2 text-slate-500 hover:bg-slate-200" aria-label="Fechar">
            <X size={18} />
          </button>
        </header>

        <div className="space-y-5 p-5">
          <label className="block space-y-1.5">
            <span className="text-xs font-black text-slate-700">Atleta que sai</span>
            <select value={outgoingKey} onChange={(eventSelect) => {
              setOutgoingKey(eventSelect.target.value);
              setSelectedProfile(null);
            }} className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-sm font-bold text-slate-800 outline-none focus:border-blue-400">
              <option value="">Selecione o atleta</option>
              {activeCategoryEntries.map((entry) => (
                <option key={`${entry.email}|${entry.pin}`} value={`${entry.email}|${entry.pin}`}>
                  {entry.name || entry.nickname} · {entry.registrationId ? String(entry.registrationId).padStart(4, '0') : entry.pin}
                </option>
              ))}
            </select>
          </label>
          {outgoing && (
            <div className="-mt-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[11px] font-semibold text-slate-600">
              {outgoingPair ? <p>Time mantido: <strong className="text-slate-800">{outgoingPair.teamCode || 'dupla fixa'}</strong> · parceiro: {outgoingPair.p1.email?.toLowerCase() === outgoing.email.toLowerCase() ? outgoingPair.p2.name || outgoingPair.p2.nickname : outgoingPair.p1.name || outgoingPair.p1.nickname}</p> : <p>Esta categoria não tem um time fixo vinculado ao atleta.</p>}
              <p className="mt-1">Partidas futuras que serão atualizadas: <strong className="text-slate-800">{futureMatchesAffected}</strong></p>
            </div>
          )}

          <div className="space-y-2">
            <label className="block space-y-1.5">
              <span className="text-xs font-black text-slate-700">Substituto</span>
              <span className="relative block">
                <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input value={search} onChange={(eventInput) => {
                  setSearch(eventInput.target.value);
                  setSelectedProfile(null);
                }} disabled={!outgoing} placeholder={outgoing ? 'Pesquise por nome, PIN, e-mail ou telefone' : 'Selecione primeiro quem sairá'} className="w-full rounded-xl border border-slate-200 py-3 pl-9 pr-3 text-sm font-semibold outline-none focus:border-blue-400 disabled:bg-slate-50" />
              </span>
            </label>
            {outgoing && <p className="text-[11px] font-medium text-slate-500">Mostrando atletas do mesmo gênero que ainda não estão ativos nesta categoria.</p>}

            {selectedProfile && (
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 text-xs font-bold text-emerald-800">
                Selecionado: {selectedProfile.name || selectedProfile.nickname} · PIN {selectedProfile.pin}
                {(event.entries || []).some((entry) => sameAthlete(entry, selectedProfile)) && <span className="block pt-1 font-semibold">A inscrição existente no evento será mantida e esta categoria será adicionada.</span>}
              </div>
            )}

            {(isSearching || profiles.length > 0 || search.trim().length >= 3) && !selectedProfile && (
              <div className="max-h-52 overflow-y-auto rounded-xl border border-slate-200">
                {isSearching ? (
                  <p className="flex items-center gap-2 p-3 text-xs font-semibold text-slate-500"><Loader2 size={14} className="animate-spin" /> Pesquisando atletas...</p>
                ) : profiles.length ? profiles.map((profile) => (
              <button key={`${profile.email}-${profile.pin}`} type="button" onClick={() => {
                setSelectedProfile(profile);
                const existing = (event.entries || []).find((entry) => sameAthlete(entry, profile));
                const partner = existing?.categoryPartners?.[category.id];
                setPartnerName(partner?.name || '');
                setPartnerEmail(partner?.email || '');
                setPartnerPhone(partner?.phone || '');
              }} className="block w-full border-b border-slate-100 px-3 py-2.5 text-left last:border-0 hover:bg-slate-50">
                    <span className="block text-xs font-black text-slate-800">{profile.name || profile.nickname}</span>
                    <span className="block text-[10px] font-semibold text-slate-500">PIN {profile.pin} · {profile.gender === 'F' ? 'Feminino' : 'Masculino'}{profile.email ? ` · ${profile.email}` : ''}</span>
                  </button>
                )) : <p className="p-3 text-xs font-semibold text-slate-500">Nenhum atleta elegível encontrado.</p>}
              </div>
            )}

            {selectedProfile && needsPartnerDetails && (
              <div className="grid gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 sm:grid-cols-2">
                <p className="text-[11px] font-black text-slate-700 sm:col-span-2">Dados do parceiro exigidos nesta categoria</p>
                <input value={partnerName} onChange={(eventInput) => setPartnerName(eventInput.target.value)} placeholder="Nome do parceiro" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-blue-400" />
                <input value={partnerEmail} onChange={(eventInput) => setPartnerEmail(eventInput.target.value)} placeholder="E-mail do parceiro" type="email" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-blue-400" />
                <input value={partnerPhone} onChange={(eventInput) => setPartnerPhone(eventInput.target.value)} placeholder="Telefone do parceiro" className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold outline-none focus:border-blue-400 sm:col-span-2" />
              </div>
            )}
          </div>

          <div className="rounded-xl border border-amber-200 bg-amber-50 px-3.5 py-3 text-[11px] font-semibold leading-relaxed text-amber-900">
            As partidas já concluídas não serão alteradas. As partidas futuras e o time fixo, quando houver, passarão a mostrar o substituto. Pagamentos registrados não serão transferidos automaticamente.
          </div>
          {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-xs font-bold text-rose-700">{error}</p>}

          <footer className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <button type="button" disabled={isSaving} onClick={onClose} className="rounded-xl border border-slate-200 px-4 py-2.5 text-xs font-black text-slate-600 hover:bg-slate-50">Cancelar</button>
            <button type="button" disabled={!outgoing || !selectedProfile || isSaving || (needsPartnerDetails && (!partnerName.trim() || !partnerEmail.trim() || !partnerPhone.trim()))} onClick={() => {
              if (!selectedProfile || !needsPartnerDetails) return void confirm();
              const profileWithPartner = { ...selectedProfile, categoryPartners: { ...(selectedProfile.categoryPartners || {}), [category.id]: { name: partnerName.trim(), email: partnerEmail.trim(), phone: partnerPhone.trim() } } };
              void confirm(profileWithPartner);
            }} className="inline-flex items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-xs font-black text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50">
              {isSaving ? <Loader2 size={15} className="animate-spin" /> : <Repeat2 size={15} />}
              Confirmar substituição
            </button>
          </footer>
        </div>
      </section>
    </div>
  );
};
