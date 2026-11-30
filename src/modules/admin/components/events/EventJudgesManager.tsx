import React, { useState, useEffect } from 'react';
import { Gavel, Plus, Loader2, Trash2 } from 'lucide-react';
import { getDb, findUserByPin } from '@infra/firebase';
import { Input } from '@shared/components/Input';

export interface EventJudgesManagerProps {
  judgePins: string[];
  judgeNamesByPin: Record<string, string>;
  canManageEventAdmins: boolean;
  isReadOnlyRegistration: boolean;
  onAddJudge: (pin: string) => void;
  onRemoveJudge: (pin: string) => void;
}

export const EventJudgesManager: React.FC<EventJudgesManagerProps> = ({
  judgePins,
  judgeNamesByPin,
  canManageEventAdmins,
  isReadOnlyRegistration,
  onAddJudge,
  onRemoveJudge,
}) => {
  const [judgePin, setJudgePin] = useState('');
  const [judgeLookupName, setJudgeLookupName] = useState('');
  const [isSearchingJudgePin, setIsSearchingJudgePin] = useState(false);
  const [pendingJudgeRemovalPin, setPendingJudgeRemovalPin] = useState<string | null>(null);

  useEffect(() => {
    const lookup = async () => {
      const pin = judgePin.toUpperCase().trim();
      if (pin.length !== 5) {
        setJudgeLookupName('');
        return;
      }

      setIsSearchingJudgePin(true);
      const db = getDb();
      if (!db) {
        setIsSearchingJudgePin(false);
        return;
      }

      try {
        const user = await findUserByPin(db, pin);
        setJudgeLookupName(user ? user.nickname : 'Usuário não localizado');
      } catch {
        setJudgeLookupName('');
      } finally {
        setIsSearchingJudgePin(false);
      }
    };

    lookup();
  }, [judgePin]);

  const handleAdd = () => {
    if (!canManageEventAdmins) return;
    const pin = judgePin.toUpperCase().trim();
    if (pin.length < 5 || judgeLookupName === 'Usuário não localizado') return;
    onAddJudge(pin);
    setJudgePin('');
    setJudgeLookupName('');
  };

  const handleQrCodeResult = async (_nickname: string, scannedPin: string) => {
    if (!canManageEventAdmins || isReadOnlyRegistration) return;
    const pin = scannedPin.toUpperCase().trim();
    if (pin.length !== 5) {
      window.alert('Não foi possível identificar um PIN válido neste QR code.');
      return;
    }
    if (judgePins.some((item) => item.toUpperCase().trim() === pin)) {
      window.alert('Este usuário já está cadastrado como juiz.');
      return;
    }

    setIsSearchingJudgePin(true);
    try {
      const db = getDb();
      const user = db ? await findUserByPin(db, pin) : null;
      if (!user) {
        window.alert('Usuário não localizado para este PIN.');
        return;
      }
      onAddJudge(pin);
      window.alert(`${user.nickname || 'Usuário'} adicionado como juiz. Toque em “Salvar evento” para gravar a alteração.`);
    } catch {
      window.alert('Não foi possível validar o PIN. Tente novamente.');
    } finally {
      setIsSearchingJudgePin(false);
    }
  };

  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
      <div className="flex items-center gap-2">
        <Gavel size={17} className="text-amber-600" />
        <div>
          <p className="text-xs font-black text-slate-900">Juízes da partida</p>
          <p className="text-[10px] font-bold text-slate-400">Podem lançar e atualizar placares das partidas do evento.</p>
        </div>
      </div>

      {!canManageEventAdmins ? (
        <p className="text-xs font-bold text-slate-400 italic">
          Somente administradores ou co-administradores podem adicionar ou remover juízes deste evento.
        </p>
      ) : (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              <Input
                type="text"
                maxLength={5}
                value={judgePin}
                disabled={isReadOnlyRegistration}
                onChange={(e) => setJudgePin(e.target.value.toUpperCase())}
                placeholder="PIN do usuário"
                enableCamera={!isReadOnlyRegistration}
                onQrCodeResult={handleQrCodeResult}
                className="h-11 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 pr-10 font-mono text-xs font-black uppercase outline-none placeholder:normal-case disabled:opacity-60"
              />
            </div>
            <button
              type="button"
              onClick={handleAdd}
              disabled={judgePin.trim().length !== 5 || isSearchingJudgePin || judgeLookupName === 'Usuário não localizado'}
              className="flex h-11 shrink-0 items-center gap-1 rounded-xl bg-amber-500 px-4 text-xs font-black text-white transition-all hover:bg-amber-600 active:scale-95 disabled:opacity-50"
            >
              {isSearchingJudgePin ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Adicionar
            </button>
          </div>
          {judgeLookupName && (
            <p className={`text-[11px] font-black px-1 ${judgeLookupName === 'Usuário não localizado' ? 'text-red-500' : 'text-emerald-600'}`}>
              {judgeLookupName}
            </p>
          )}
        </div>
      )}

      {judgePins.length === 0 ? (
        <p className="text-xs font-bold text-slate-400 italic">Nenhum juiz cadastrado no evento.</p>
      ) : (
        <div className="space-y-2 pt-1">
          {judgePins.map((pin) => {
            const normalizedPin = pin.toUpperCase().trim();
            const displayName = judgeNamesByPin[normalizedPin] || 'Juiz';
            const isPendingRemoval = pendingJudgeRemovalPin === normalizedPin;

            return (
              <div key={normalizedPin} className="flex items-center justify-between gap-2 p-2.5 rounded-xl border border-slate-200 bg-slate-50">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-black text-slate-800 truncate">{displayName}</p>
                  <p className="text-[10px] font-mono font-bold text-slate-400">PIN: {normalizedPin}</p>
                </div>
                {canManageEventAdmins && (
                  isPendingRemoval ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          onRemoveJudge(normalizedPin);
                          setPendingJudgeRemovalPin(null);
                        }}
                        className="px-2 py-1 text-[10px] font-black bg-red-600 text-white rounded-lg active:scale-95 cursor-pointer"
                      >
                        Confirmar
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingJudgeRemovalPin(null)}
                        className="px-2 py-1 text-[10px] font-black bg-slate-200 text-slate-600 rounded-lg active:scale-95 cursor-pointer"
                      >
                        Cancelar
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setPendingJudgeRemovalPin(normalizedPin)}
                      className="p-1.5 text-slate-400 hover:text-red-500 rounded-lg transition-colors cursor-pointer"
                      title="Remover juiz"
                    >
                      <Trash2 size={15} />
                    </button>
                  )
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
