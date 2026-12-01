
import React, { useState, useEffect, useCallback } from 'react';
import { User, ShieldCheck, Save, Loader2, LogOut, Smartphone, Laptop, Watch, CheckCircle2, AlertCircle, Mic, MapPin, Camera, RotateCw, Star, Eye, EyeOff, Hash, Fingerprint } from 'lucide-react';
import { Input } from '@shared/components/Input';
import { Button } from '@shared/components/Button';
import { MatchSettings } from '../../../types';
import type { UserProfile } from '@modules/auth/types';
import { formatPortugueseName, applyGoldenRule } from '@shared/utils/formatters';
import { MarsIcon, VenusIcon } from '@shared/components/GenderIcons';
import { APP_VERSION } from '../../../constants';
import {
  detectDeviceLabel,
  readLocalDeviceLabel,
  saveLocalDeviceLabel,
} from '../services/profileDevice';
import {
  checkProfilePermissions,
  measureProfileLatency,
  requestProfilePermission,
  type ProfilePermissionStatus,
  type RequestableProfilePermission,
} from '../services/profilePermissions';
import { reloadAppWithFreshVersion } from '../services/profileVersionUpdate';
import { requestFirebaseAccess } from '@modules/auth/services/firebaseAccess';

interface Props {
  profile: UserProfile;
  setProfile: (profile: UserProfile) => void;
  onSave: () => Promise<void>;
  onLogout: () => void;
  onGoAdmin?: () => void; 
  onCheckUpdate?: () => Promise<string | boolean>;
  setIsUpdatingVersion?: (val: boolean) => void;
  settings?: MatchSettings;
  setSettings?: React.Dispatch<React.SetStateAction<MatchSettings>>;
  onVersionTap?: () => void;
}

const getDeviceIcon = (label: string) => {
  const l = label.toLowerCase();
  if (l.includes('rel')) return Watch;
  if (l.includes('cel') || l.includes('phone')) return Smartphone;
  return Laptop;
};

const guessGender = (name: string): 'M' | 'F' | undefined => {
  if (!name) return undefined;
  const firstWord = name.trim().split(' ')[0].toUpperCase();
  if (!firstWord || firstWord.length < 2) return undefined;
  const lastChar = firstWord.slice(-1);
  const femaleExceptions = ['ALICE', 'BEATRIZ', 'RAQUEL', 'ESTER', 'RUTE', 'IRIS'];
  if (femaleExceptions.includes(firstWord)) return 'F';
  return lastChar === 'A' ? 'F' : 'M';
};

const formatPhone = (value: string) => {
  const digits = value.replace(/\D/g, '').slice(0, 11);
  if (!digits) return '';
  if (digits.length <= 2) return `(${digits}`;
  if (digits.length <= 7) return `(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  return `(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
};


export const ProfileScreen: React.FC<Props> = ({ profile, setProfile, onSave, onLogout, onGoAdmin, onCheckUpdate, setIsUpdatingVersion, settings, setSettings, onVersionTap }) => {
  const [isSaving, setIsSaving] = useState(false);
  const [requesting, setRequesting] = useState<string | null>(null);
  const [isTestingLat, setIsTestingLat] = useState(false);
  const [latency, setLatency] = useState<number | null>(null);
  const [showPin, setShowPin] = useState(false);
  const [permissions, setPermissions] = useState<Record<string, ProfilePermissionStatus>>({
    mic: 'checking',
    loc: 'checking',
    cam: 'checking'
  });

  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [updateFeedback, setUpdateFeedback] = useState<string | null>(null);
  const [remoteVersionFound, setRemoteVersionFound] = useState<string | null>(null);
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyFeedback, setPasskeyFeedback] = useState('');

  const [localDeviceLabel, setLocalDeviceLabel] = useState(() => {
    return readLocalDeviceLabel();
  });

  const isPremium = profile.planType === 'premium';

  const registerPasskey = async () => {
    setPasskeyBusy(true);
    setPasskeyFeedback('');
    try {
      if (!window.isSecureContext || !window.PublicKeyCredential) throw new Error('A biometria não está disponível neste navegador. Use o endereço seguro do MyPlacar.');
      const [{ getAuthInstance }, { startRegistration }] = await Promise.all([
        import('@infra/firebase/authClient'), import('@simplewebauthn/browser'),
      ]);
      const auth = getAuthInstance();
      if (!auth) throw new Error('Firebase Auth não está disponível.');
      await auth.authStateReady();
      const user = auth.currentUser;
      if (!user || user.email?.trim().toLowerCase() !== profile.email.trim().toLowerCase()) throw new Error('Entre novamente na sua conta Firebase para cadastrar a biometria.');
      const token = await user.getIdToken();
      const { options, challengeId } = await requestFirebaseAccess('passkey-register-options', {}, token);
      const response = await startRegistration({ optionsJSON: options });
      await requestFirebaseAccess('passkey-register-verify', { challengeId, response }, token);
      setPasskeyFeedback('Biometria cadastrada. Você poderá usá-la na próxima entrada neste domínio.');
    } catch (error) {
      setPasskeyFeedback(error instanceof Error ? error.message : 'Não foi possível cadastrar a biometria.');
    } finally { setPasskeyBusy(false); }
  };

  // Detecção automática de hardware
  useEffect(() => {
    if (!localDeviceLabel) {
      const detected = detectDeviceLabel(settings?.isWatchMode);
      setLocalDeviceLabel(detected);
      saveLocalDeviceLabel(detected);
    }
  }, [settings?.isWatchMode, localDeviceLabel]);

  const checkPermissions = useCallback(async () => {
    const nextStates = await checkProfilePermissions();
    setPermissions(prev => ({ ...prev, ...nextStates }));
  }, []);

  const testLatency = async () => {
    if (isTestingLat) return;
    setIsTestingLat(true);
    try {
      setLatency(await measureProfileLatency());
    } finally {
      setIsTestingLat(false);
    }
  };

  useEffect(() => {
    checkPermissions();
    testLatency();
  }, [checkPermissions]);

  const requestPermission = async (type: RequestableProfilePermission) => {
    setRequesting(type);
    try {
      await requestProfilePermission(type);
      await checkPermissions();
    } catch {
      setPermissions(prev => ({ ...prev, [type]: 'denied' }));
    } finally { setRequesting(null); }
  };

  const handleManualUpdateCheck = async () => {
    if (isCheckingUpdate || !onCheckUpdate) return;
    
    if (remoteVersionFound && setIsUpdatingVersion) {
      const confirmUpdate = globalThis.confirm(`Nova versão ${remoteVersionFound} disponível. Deseja atualizar agora?`);
      if (confirmUpdate) {
        setIsUpdatingVersion(true);
        await reloadAppWithFreshVersion(remoteVersionFound);
      }
      return;
    }

    setIsCheckingUpdate(true);
    setUpdateFeedback(null);
    try {
      const result = await onCheckUpdate();
      if (!result) {
        setUpdateFeedback("App atualizado");
        setTimeout(() => setUpdateFeedback(null), 2500);
      } else if (typeof result === 'string') {
        setRemoteVersionFound(result);
      }
    } catch (e) {
      setUpdateFeedback("Erro na rede");
      setTimeout(() => setUpdateFeedback(null), 2500);
    } finally {
      setIsCheckingUpdate(false);
    }
  };

  const isAdmin = profile.email?.toLowerCase().trim() === 'celsomramalho@gmail.com';

  const permissionItems = [
    { id: 'mic', label: 'Microfone', sublabel: 'Para comandos de voz', icon: <Mic size={22} />, color: 'bg-blue-50 text-blue-500' },
    { id: 'loc', label: 'Localização', sublabel: 'Para mapa das partidas', icon: <MapPin size={22} />, color: 'bg-green-50 text-green-500' },
    { id: 'cam', label: 'Câmera', sublabel: 'Para escanear parceiros', icon: <Camera size={22} />, color: 'bg-emerald-50 text-emerald-500' },
  ];

  const handleNameChange = (val: string) => {
    const formatted = formatPortugueseName(val);
    const guessed = guessGender(formatted);
    setProfile({ 
      ...profile, 
      name: formatted, 
      gender: guessed || profile.gender || 'M' 
    });
  };

  return (
    <div className="flex flex-col gap-6 pb-6 animate-in fade-in duration-500">
      <section className="bg-white rounded-[2.5rem] p-7 shadow-sm border border-gray-100 space-y-8">
        <div id="profile-header" className="flex items-center gap-4 border-b border-gray-50 pb-6 relative">
          <div className="w-16 h-16 bg-blue-50 rounded-2xl flex items-center justify-center text-blue-500 relative">
            <User size={32} />
            {isAdmin && <div className="absolute -top-1 -right-1 bg-blue-600 text-white p-1 rounded-full border-2 border-white shadow-sm"><ShieldCheck size={12} fill="currentColor" /></div>}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1">
              <h3 className="text-xl font-black text-black truncate">{profile.nickname || profile.name || 'Usuário'}</h3>
              {isPremium && (
                <div className="bg-blue-600 text-white text-[9px] font-black px-2 py-0.5 rounded-full flex items-center gap-1 shadow-sm">
                  <Star size={8} fill="currentColor" /> Premium
                </div>
              )}
            </div>
            <p className="text-xs font-bold text-black truncate lowercase">{profile.email}</p>
          </div>
        </div>

        <div className="space-y-6">
          <div id="profile-name" className="space-y-6">
            <Input 
              label={<div className="flex items-center gap-2"><User size={16} className="text-blue-600" /> <span>Nome completo</span></div>} 
              value={profile.name} 
              onChange={(e) => handleNameChange(e.target.value)} 
            />
            
            <div className="flex gap-2 items-end">
              <div className="flex-1">
                <Input 
                  label={<div className="flex items-center gap-2"><Mic size={16} className="text-blue-600" /> <span>Como quer ser chamado</span></div>} 
                  value={profile.nickname} 
                  onChange={(e) => setProfile({ ...profile, nickname: formatPortugueseName(e.target.value) })} 
                />
              </div>
              <button 
                onClick={() => setProfile({ ...profile, gender: profile.gender === 'M' ? 'F' : 'M' })} 
                className={`w-[42px] h-[44px] rounded-2xl border-2 flex items-center justify-center shrink-0 transition-all active:scale-90 ${profile.gender === 'F' ? 'bg-pink-50 text-pink-600 border-pink-100' : 'bg-sky-50 text-sky-600 border-sky-100'}`}
              >
                {profile.gender === 'F' ? <VenusIcon /> : <MarsIcon />}
              </button>
            </div>
          </div>
          
          <div id="profile-device-name" className="flex gap-2 items-end">
            <div className="flex-1">
              <Input 
                label={<div className="flex items-center gap-2"><Smartphone size={16} className="text-blue-600" /> <span>Nome deste aparelho</span></div>} 
                value={localDeviceLabel} 
                onChange={(e) => {
                  const val = applyGoldenRule(e.target.value, true);
                  setLocalDeviceLabel(val);
                  saveLocalDeviceLabel(val);
                  if (settings && setSettings) {
                    setSettings({ ...settings, deviceLabel: val });
                  }
                }} 
                placeholder="Ex: Note, Celular, Tablet"
              />
            </div>
            <div className="w-[42px] h-[44px] rounded-2xl border-2 border-slate-100 bg-slate-50 text-slate-400 flex items-center justify-center shrink-0">
              {React.createElement(getDeviceIcon(localDeviceLabel), { size: 14 })}
            </div>
          </div>

          <div id="profile-pin">
            <Input 
              label={<div className="flex items-center gap-2"><Hash size={16} className="text-blue-600" /> <span>Seu pin</span></div>} 
              value={profile.pin} 
              readOnly 
              type={showPin ? "text" : "password"}
              rightAction={
                <button onClick={() => setShowPin(!showPin)} className={`p-2 transition-colors ${showPin ? 'text-green-500' : 'text-red-500'}`}>
                  {showPin ? <EyeOff size={20} /> : <Eye size={20} />}
                </button>
              }
            />
          </div>

          <div id="profile-phone">
            <label className="block text-[11px] font-black text-slate-500 ml-1 mb-1">
              <span className="flex items-center gap-1.5"><Smartphone size={14} className="text-blue-600" /> Seu telefone</span>
            </label>
            <input
              type="tel"
              inputMode="numeric"
              placeholder="(11) 91234-9988"
              value={formatPhone(profile.phone || '')}
              onChange={(e) => setProfile({ ...profile, phone: e.target.value.replace(/\D/g, '').slice(0, 11) })}
              className="w-full h-11 bg-slate-50 border border-slate-200 rounded-2xl px-4 font-bold text-sm outline-none focus:border-blue-400 focus:ring-2 focus:ring-blue-50 transition-all"
            />
          </div>
        </div>
        
        {isAdmin && onGoAdmin && (
          <Button onClick={onGoAdmin} className="w-full !bg-blue-600 !text-white !rounded-2xl py-4 flex gap-2 font-black shadow-lg">
             <ShieldCheck size={20} /> Painel administrativo
          </Button>
        )}
      </section>

      <section id="profile-privacy" className="bg-white rounded-[2.5rem] p-8 shadow-sm border border-gray-100">
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-full bg-blue-50 flex items-center justify-center text-blue-600">
              <ShieldCheck size={20} />
            </div>
            <h4 className="text-lg font-black text-black tracking-tight">Privacidade</h4>
          </div>
          <button onClick={checkPermissions} className="p-2 text-blue-500 active:scale-90"><RotateCw size={18} /></button>
        </div>
        
        <div className="space-y-1">
          {permissionItems.map((item, idx, arr) => {
            const status = permissions[item.id];
            return (
              <div key={item.id} className={`grid grid-cols-[48px_1fr_80px] items-center py-5 ${idx !== arr.length - 1 ? 'border-b border-gray-50' : ''}`}>
                <div className={`p-2.5 ${item.color} rounded-2xl w-11 h-11 flex items-center justify-center shrink-0`}>
                  {item.icon}
                </div>
                <div className="ml-2 flex flex-col min-w-0 pr-1">
                  <span className="text-base font-black text-black tracking-tight truncate leading-none">{item.label}</span>
                  <span className="text-[10px] font-bold text-black mt-1 leading-tight">{item.sublabel}</span>
                </div>
                <div className="flex justify-end">
                  {status === 'granted' ? (
                      <div className="flex items-center gap-1 text-green-500">
                         <CheckCircle2 size={20} />
                         <span className="text-[10px] font-black uppercase">Ativo</span>
                      </div>
                    ) : status === 'unavailable' ? (
                      <div className="flex items-center gap-1 text-slate-400">
                         <AlertCircle size={20} />
                         <span className="text-[10px] font-black uppercase">Inat.</span>
                      </div>
                    ) : status === 'denied' ? (
                      <button
                        onClick={() => requestPermission(item.id as 'mic' | 'loc' | 'cam')}
                        disabled={requesting === item.id}
                        className="text-[10px] font-black text-white px-3 py-2 bg-red-500 rounded-xl active:scale-95 shadow-sm transition-all"
                      >
                        {requesting === item.id ? <Loader2 size={12} className="animate-spin" /> : 'Tentar'}
                      </button>
                    ) : (
                      <button 
                        onClick={() => requestPermission(item.id as 'mic' | 'loc' | 'cam')} 
                        disabled={requesting === item.id} 
                        className="text-[10px] font-black text-white px-4 py-2 bg-blue-600 rounded-xl active:scale-95 shadow-sm transition-all"
                      >
                        {requesting === item.id ? <Loader2 size={12} className="animate-spin" /> : 'Permitir'}
                      </button>
                    )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      <section className="bg-white rounded-[2rem] p-6 shadow-sm border border-gray-100 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-full bg-violet-50 text-violet-600 flex items-center justify-center"><Fingerprint size={20} /></div>
          <div><h4 className="font-black text-slate-900">Entrar com biometria</h4><p className="text-xs font-semibold text-slate-500">Use a digital, o rosto ou o bloqueio seguro deste aparelho.</p></div>
        </div>
        <Button onClick={registerPasskey} disabled={passkeyBusy} className="w-full py-4 rounded-2xl bg-violet-600 text-white font-black flex items-center justify-center gap-2">
          {passkeyBusy ? <Loader2 size={18} className="animate-spin" /> : <Fingerprint size={18} />} Cadastrar biometria neste aparelho
        </Button>
        {passkeyFeedback && <p role="status" className="text-xs font-bold text-slate-600">{passkeyFeedback}</p>}
      </section>

      <div className="flex flex-col gap-4 mt-2">
        <div id="profile-save">
          <Button 
            onClick={async () => { setIsSaving(true); await onSave(); setIsSaving(false); }} 
            disabled={isSaving} 
            className="w-full py-6 rounded-[2rem] shadow-xl font-black bg-blue-600 tracking-tight text-lg text-white flex items-center justify-center gap-4"
          >
            {isSaving ? <Loader2 className="animate-spin" /> : <><Save size={24} /> Salvar perfil</>}
          </Button>
        </div>
      </div>
    </div>
  );
};
