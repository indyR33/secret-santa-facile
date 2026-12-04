import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  PLATFORM_ID,
  computed,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import { isPlatformBrowser } from '@angular/common';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatIconModule } from '@angular/material/icon';
import {
  ActiveSection,
  AnonymousMessage,
  AnonymousSenderRole,
  GiftStatus,
  Participant,
  SecretSantaEvent,
  WishItem,
  WishPriority,
  sanitizeCoverImageUrl,
} from './models/secret-santa.model';
import { SecretSantaStore } from './services/secret-santa-store';

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: 'app-root',
  imports: [ReactiveFormsModule, MatIconModule],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App implements OnInit {
  readonly store = inject(SecretSantaStore);
  private readonly fb = inject(FormBuilder);
  private readonly platformId = inject(PLATFORM_ID);
  private readonly isBrowser = isPlatformBrowser(this.platformId);

  // Chemins des illustrations générées sur mesure
  readonly heroImageUrl = '/src/assets/images/hero_santa_workshop_1794215680024.jpg';
  readonly envelopeImageUrl = '/src/assets/images/card_secret_envelope_1794215680737.jpg';
  readonly mailboxImageUrl = '/src/assets/images/post_office_mailbox_1794215681624.jpg';

  readonly workshopPhotoPresets: readonly { label: string; url: string }[] = [
    { label: 'Atelier du Père Noël', url: '/src/assets/images/hero_santa_workshop_1794215680024.jpg' },
    { label: 'Boîte aux lettres', url: '/src/assets/images/post_office_mailbox_1794215681624.jpg' },
    { label: 'Enveloppe scellée', url: '/src/assets/images/card_secret_envelope_1794215680737.jpg' },
    { label: 'Cadeau de Noël', url: '/assets/images/guide_gift_progress_1796226851867.jpg' },
  ];

  readonly brokenImages = signal<Record<string, boolean>>({});

  // Navigation principale (4 vues)
  readonly activeSection = signal<ActiveSection>('workshop');
  readonly showNewEventModal = signal<boolean>(false);
  readonly isEditingEventHeader = signal<boolean>(false);
  readonly isSavingEventHeader = signal<boolean>(false);
  readonly isEditingEventPhoto = signal<boolean>(false);
  readonly isSavingEventPhoto = signal<boolean>(false);
  readonly isProcessingPhotoFile = signal<boolean>(false);
  readonly photoEditorError = signal<string | null>(null);
  readonly draftPhotoUrl = signal<string>('');
  readonly eventToDelete = signal<SecretSantaEvent | null>(null);
  readonly isDeletingEvent = signal<boolean>(false);

  readonly activeHeroImageUrl = computed<string>(() => {
    const custom = sanitizeCoverImageUrl(this.store.activeEvent()?.coverImageUrl);
    return custom || this.heroImageUrl;
  });

  readonly canEditActiveEvent = computed<boolean>(() => {
    const evt = this.store.activeEvent();
    if (!evt || this.store.isGuestMode()) return false;
    if (evt.status === 'completed') return false;
    const user = this.store.currentUser();
    if (user) {
      return evt.ownerId === user.uid;
    }
    return true;
  });

  // Authentification de l'organisateur (Google SSO ou Email & Mot de passe)
  readonly showAuthModal = signal<boolean>(false);
  readonly authTab = signal<'signin' | 'register'>('signin');
  readonly showForgotPassword = signal<boolean>(false);
  readonly isSubmittingAuth = signal<boolean>(false);

  // État pour la révélation par code PIN et session participant déverrouillée
  readonly selectedParticipantForPin = signal<Participant | null>(null);
  readonly unlockedParticipantId = signal<string | null>(null);
  readonly pinError = signal<string | null>(null);
  readonly showDemoPinHint = signal<boolean>(true);
  readonly showAllPinCodes = signal<boolean>(false);
  readonly transmittedPinMap = signal<Record<string, boolean>>({});

  // Métadonnées auteur, RGPD & consentement cookies / stockage local
  readonly appAuthor = 'Richard D.';
  readonly appRepoUrl = 'https://github.com/indyR33/secret-santa-facile';
  readonly rgpdEmail = '62880332+indyR33@users.noreply.github.com';
  readonly showRgpdModal = signal<boolean>(false);
  readonly showHelpModal = signal<boolean>(false);
  readonly activeHelpTab = signal<'guide' | 'faq'>('guide');
  readonly expandedFaqIndex = signal<number | null>(0);
  readonly showCookieBanner = signal<boolean>(false);
  readonly cookieConsentChoice = signal<'accepted' | 'essential' | null>(null);
  private readonly cookieConsentStorageKey = 'ssf_cookie_consent_v1';

  // Filtres pour la vue Listes de souhaits
  readonly selectedWishParticipantId = signal<string>('ALL');
  readonly wishSortOrder = signal<'priority' | 'priceAsc' | 'priceDesc'>('priority');

  // Canal actif dans le Bureau de Poste Anonyme ('to_target' = j'écris à ma cible, 'from_santa' = je réponds à mon Père Noël)
  readonly activeChatChannel = signal<'to_target' | 'from_santa'>('to_target');

  // Suivi des messages non lus pour le Poste Anonyme (par participant et événement)
  private readonly lastReadMessagesMapStorageKey = 'ssf_last_read_messages_v2';
  readonly lastReadMessagesMap = signal<Record<string, number>>({});

  private getMessageTimestamp(m: AnonymousMessage): number {
    return (
      this.store.extractTimestampDate(m.createdAt)?.getTime() ||
      (m.createdAtIso ? Date.parse(m.createdAtIso) : 0)
    );
  }

  private readonly incomingMessagesForUnlocked = computed<AnonymousMessage[]>(() => {
    const me = this.unlockedParticipant();
    if (!me) return [];
    return this.store.messages().filter((m) => {
      const fromMySanta = m.targetParticipantId === me.id && m.senderRole === 'santa';
      const fromMyTarget =
        Boolean(me.assignedToId) &&
        m.targetParticipantId === me.assignedToId &&
        m.senderRole === 'recipient';
      return fromMySanta || fromMyTarget;
    });
  });

  readonly hasUnreadMessages = computed<boolean>(() => {
    if (this.activeSection() === 'messages') return false;
    const me = this.unlockedParticipant();
    if (!me) return false;
    const incoming = this.incomingMessagesForUnlocked();
    if (incoming.length === 0) return false;
    const key = `${me.eventId}_${me.id}`;
    const lastRead = this.lastReadMessagesMap()[key] ?? 0;
    return incoming.some((m) => this.getMessageTimestamp(m) > lastRead);
  });

  // Formulaires réactifs
  readonly authEmailForm = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(6)]],
  });

  readonly authRegisterForm = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(60)]],
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required, Validators.minLength(6)]],
  });

  readonly forgotPasswordForm = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
  });

  readonly newEventForm = this.fb.nonNullable.group({
    title: ['Noël des Lutins Gourmands 2026', [Validators.required, Validators.minLength(2), Validators.maxLength(100)]],
    subtitle: [
      'Échange de cadeaux surprises autour d’un chocolat chaud aux épices !',
      [Validators.maxLength(240)],
    ],
    eventDate: ['2026-12-24', [Validators.required]],
    location: ['Salon familial · Lyon', [Validators.required, Validators.maxLength(120)]],
    budget: [30, [Validators.required, Validators.min(1), Validators.max(10000)]],
  });

  readonly editEventHeaderForm = this.fb.nonNullable.group({
    title: ['', [Validators.required, Validators.minLength(2), Validators.maxLength(100)]],
    subtitle: ['', [Validators.maxLength(240)]],
  });

  readonly editEventPhotoForm = this.fb.nonNullable.group({
    imageUrl: ['', [Validators.maxLength(1000)]],
  });

  readonly participantForm = this.fb.nonNullable.group({
    name: ['', [Validators.required, Validators.minLength(1), Validators.maxLength(60)]],
    roleNote: ['', [Validators.maxLength(100)]],
  });

  readonly exclusionForm = this.fb.nonNullable.group({
    giverId: ['', [Validators.required]],
    excludedId: ['', [Validators.required]],
    bidirectional: [true],
  });

  // Règle de tirage forcé (accessible uniquement par l'organisateur)
  readonly forcedMatchForm = this.fb.nonNullable.group({
    giverId: ['', [Validators.required]],
    forcedReceiverId: ['', [Validators.required]],
  });

  readonly pinUnlockForm = this.fb.nonNullable.group({
    pinCode: ['', [Validators.required, Validators.pattern(/^[0-9]{4}$/)]],
  });

  readonly changePinForm = this.fb.nonNullable.group({
    newPinCode: ['', [Validators.required, Validators.pattern(/^[0-9]{4}$/)]],
  });

  readonly wishForm = this.fb.nonNullable.group({
    participantId: ['', [Validators.required]],
    title: ['', [Validators.required, Validators.minLength(1), Validators.maxLength(120)]],
    details: ['', [Validators.maxLength(300)]],
    linkUrl: ['', [Validators.maxLength(500)]],
    estimatedPrice: [25, [Validators.required, Validators.min(0), Validators.max(10000)]],
    priority: ['high' as WishPriority, [Validators.required]],
  });

  readonly messageForm = this.fb.nonNullable.group({
    content: ['', [Validators.required, Validators.minLength(1), Validators.maxLength(500)]],
  });

  // Questions rapides suggérées pour le Bureau de Poste Anonyme
  readonly quickPrompts: readonly string[] = [
    'Ho ho ho ! Quelle est ta taille de pull ou de t-shirt ?',
    'As-tu des allergies ou des préférences gourmandes particulières ?',
    'Préfères-tu une surprise utile au quotidien ou un objet créatif ?',
    'Parmi ta liste de souhaits, lequel te ferait le plus briller les yeux ?',
  ];

  // Éléments de la Foire aux Questions (FAQ)
  readonly faqItems: readonly { question: string; answer: string }[] = [
    {
      question: 'Les participants doivent-ils créer un compte pour participer ?',
      answer:
        "Non, aucune inscription n'est requise pour les participants. Seul l'organisateur se connecte (Google SSO ou e-mail/mot de passe) pour créer et administrer l'atelier. Chaque participant ouvre simplement son lien secret avec son code PIN à 4 chiffres.",
    },
    {
      question: 'Comment transmettre les liens secrets et les codes PIN facilement ?',
      answer:
        "Dans l'onglet Atelier, utilisez « Copier tous les liens secrets » pour partager les accès individuels en un seul message dans votre groupe (les codes PIN n'y figurent pas). Ensuite, dans « Mission et PIN », cliquez sur « Afficher tous les codes PIN », puis sur le code PIN de chaque personne : « code PIN: XXXX » est copié dans le presse-papiers et le bouton passe au vert (« Copié / Envoyé ») pour suivre vos envois en privé.",
    },
    {
      question: "L'organisateur peut-il savoir qui offre un cadeau à qui ?",
      answer:
        "Non. Le tirage aléatoire reste strictement protégé derrière le code PIN personnel de chaque participant. L'organisateur n'a accès qu'aux éventuelles règles de tirage forcé qu'il a lui-même définies et au suivi global d'avancement des cadeaux.",
    },
    {
      question: 'Un participant peut-il modifier son code PIN après ouverture ?',
      answer:
        "Oui. Une fois son enveloppe déverrouillée avec le code PIN reçu en privé, un formulaire dans son espace mission lui permet d'enregistrer un nouveau code PIN personnel à 4 chiffres.",
    },
    {
      question: 'Que faire si le tirage au sort indique qu’aucune combinaison n’est possible ?',
      answer:
        "Cela signifie que les exclusions (ou règles forcées) cumulées empêchent de former une boucle complète valide. Retirez une ou deux règles d'exclusion dans le panneau de droite jusqu'à ce que l'indicateur repasse au vert.",
    },
    {
      question: 'Un participant peut-il détecter une règle de tirage forcé ?',
      answer:
        'Non. L’affichage de la mission et des enveloppes est strictement identique à un tirage au sort aléatoire classique, et les règles forcées ne sont visibles que par l’organisateur connecté.',
    },
    {
      question: 'Combien de temps les données de mon atelier sont-elles conservées ?',
      answer:
        'Conformément à notre politique RGPD, toutes les données d’un atelier (participants, codes PIN, listes de souhaits et messages anonymes) sont automatiquement et définitivement supprimées 3 mois après sa création. L’organisateur peut aussi supprimer un atelier à tout moment via « Supprimer l’atelier ».',
    },
  ];

  // Signaux calculés pour l'interface
  readonly daysUntilEvent = computed<number>(() => {
    const evt = this.store.activeEvent();
    if (!evt || !evt.eventDate) return 0;
    const target = Date.parse(evt.eventDate);
    if (Number.isNaN(target)) return 0;
    const now = Date.now();
    const diffDays = Math.ceil((target - now) / (1000 * 60 * 60 * 24));
    return Math.max(0, diffDays);
  });

  readonly unlockedParticipant = computed<Participant | null>(() => {
    const id = this.unlockedParticipantId();
    if (!id) return null;
    return this.store.participants().find((p) => p.id === id) ?? null;
  });

  readonly unlockedTargetParticipant = computed<Participant | null>(() => {
    const giver = this.unlockedParticipant();
    if (!giver || !giver.assignedToId) return null;
    return this.store.participants().find((p) => p.id === giver.assignedToId) ?? null;
  });

  readonly unlockedTargetWishes = computed<WishItem[]>(() => {
    const target = this.unlockedTargetParticipant();
    if (!target) return [];
    return this.store.wishes().filter((w) => w.participantId === target.id);
  });

  readonly exclusionPairs = computed(() => {
    const parts = this.store.participants();
    const mapById = new Map(parts.map((p) => [p.id, p]));
    const pairs: {
      key: string;
      giver: Participant;
      excluded: Participant;
      isMutual: boolean;
    }[] = [];
    const seenMutual = new Set<string>();

    for (const giver of parts) {
      for (const exId of giver.excludedIds) {
        const excluded = mapById.get(exId);
        if (!excluded) continue;
        const isMutual = excluded.excludedIds.includes(giver.id);
        if (isMutual) {
          const sortedKey = [giver.id, excluded.id].sort().join('__');
          if (seenMutual.has(sortedKey)) continue;
          seenMutual.add(sortedKey);
          pairs.push({
            key: sortedKey,
            giver,
            excluded,
            isMutual: true,
          });
        } else {
          pairs.push({
            key: `${giver.id}->${excluded.id}`,
            giver,
            excluded,
            isMutual: false,
          });
        }
      }
    }
    return pairs;
  });

  /**
   * Liste des règles de tirage forcé (confidentielles pour l'organisateur)
   */
  readonly forcedAssignmentsList = computed(() => {
    const parts = this.store.participants();
    const mapById = new Map(parts.map((p) => [p.id, p]));
    return parts
      .filter((p) => Boolean(p.forcedReceiverId && p.forcedReceiverId.trim() !== ''))
      .map((giver) => {
        const receiver = mapById.get(giver.forcedReceiverId!) ?? null;
        return {
          giver,
          receiver,
        };
      });
  });

  /**
   * Suivi anonymisé par destinataire : permet à chacun de savoir où en est le cadeau
   * qui lui est destiné sans jamais révéler l'identité de son Père Noël Secret !
   */
  readonly anonymizedRecipientProgress = computed(() => {
    const parts = this.store.participants();
    return parts.map((recipient) => {
      const secretSanta = parts.find((p) => p.assignedToId === recipient.id);
      const status: GiftStatus = secretSanta ? secretSanta.giftStatus : 'idea';
      return {
        recipient,
        giftStatus: status,
        santaHasRevealed: secretSanta ? secretSanta.hasRevealed : false,
      };
    });
  });

  readonly filteredWishes = computed<WishItem[]>(() => {
    const filterId = this.selectedWishParticipantId();
    const sort = this.wishSortOrder();
    const list = this.store
      .wishes()
      .filter((w) => filterId === 'ALL' || w.participantId === filterId);

    const priorityRank: Record<WishPriority, number> = {
      dream: 3,
      high: 2,
      normal: 1,
    };

    return [...list].sort((a, b) => {
      if (sort === 'priority') {
        return priorityRank[b.priority] - priorityRank[a.priority];
      }
      if (sort === 'priceAsc') {
        return a.estimatedPrice - b.estimatedPrice;
      }
      return b.estimatedPrice - a.estimatedPrice;
    });
  });

  readonly selectedFilteredParticipant = computed<Participant | null>(() => {
    const filterId = this.selectedWishParticipantId();
    if (filterId === 'ALL') return null;
    return this.store.participants().find((p) => p.id === filterId) ?? null;
  });

  readonly activeThreadMessages = computed<AnonymousMessage[]>(() => {
    const me = this.unlockedParticipant();
    if (!me) return [];
    const channel = this.activeChatChannel();
    const all = this.store.messages();

    if (channel === 'to_target') {
      // Canal où je suis le Père Noël Secret : le fil porte sur ma cible (me.assignedToId)
      if (!me.assignedToId) return [];
      return all.filter((m) => m.targetParticipantId === me.assignedToId);
    } else {
      // Canal où je suis le destinataire : le fil porte sur moi-même (me.id)
      return all.filter((m) => m.targetParticipantId === me.id);
    }
  });

  private hasProcessedDeepLink = false;

  constructor() {
    effect(() => {
      const participants = this.store.participants();
      if (!this.isBrowser) return;

      const params = new URLSearchParams(window.location.search);
      const deepParticipantId = params.get('participant');
      const deepEventId = params.get('event');

      // Dès qu'un lien contient un identifiant d'événement ou de participant et qu'on est en mode invité,
      // on positionne la vue directement sur les enveloppes secrètes
      if ((deepEventId || deepParticipantId) && !this.store.currentUser()) {
        this.activeSection.set('reveal');
      }

      // Si le lien cible un participant particulier et que la liste est chargée depuis Firestore
      if (deepParticipantId && !this.hasProcessedDeepLink && participants.length > 0) {
        const found = participants.find((p) => p.id === deepParticipantId);
        if (found) {
          this.hasProcessedDeepLink = true;
          this.activeSection.set('reveal');
          this.openPinModal(found);
          this.store.showToast(
            `Bienvenue ${found.name} ! Déverrouillez votre enveloppe secrète avec votre code PIN.`
          );
        }
      }

      // Synchronise le destinataire du formulaire de souhait :
      // si un participant est connecté via son PIN, il ne peut ajouter des idées que pour lui-même.
      const unlocked = this.unlockedParticipant();
      if (unlocked) {
        if (this.wishForm.controls.participantId.value !== unlocked.id) {
          this.wishForm.patchValue({ participantId: unlocked.id });
        }
      } else if (
        participants.length > 0 &&
        !participants.some((p) => p.id === this.wishForm.controls.participantId.value)
      ) {
        this.wishForm.patchValue({ participantId: participants[0].id });
      }
    });

    effect(() => {
      if (this.activeSection() !== 'messages') return;
      const me = this.unlockedParticipant();
      if (!me) return;
      const incoming = this.incomingMessagesForUnlocked();
      const maxIncoming = incoming.reduce(
        (max, m) => Math.max(max, this.getMessageTimestamp(m)),
        0
      );
      this.markMessagesAsReadFor(me, maxIncoming);
    });
  }

  private markMessagesAsReadFor(me: Participant, maxIncoming: number): void {
    const key = `${me.eventId}_${me.id}`;
    const currentMap = untracked(() => this.lastReadMessagesMap());
    const existing = currentMap[key];
    if (existing === undefined || existing < maxIncoming) {
      const nextReadTime = Math.max(Date.now(), maxIncoming);
      const updated = { ...currentMap, [key]: nextReadTime };
      this.lastReadMessagesMap.set(updated);
      if (this.isBrowser) {
        try {
          window.localStorage.setItem(
            this.lastReadMessagesMapStorageKey,
            JSON.stringify(updated)
          );
        } catch {
          // ignore localStorage errors
        }
      }
    }
  }

  ngOnInit(): void {
    this.loadCookieConsent();
    if (this.isBrowser) {
      try {
        const saved = window.localStorage.getItem(this.lastReadMessagesMapStorageKey);
        if (saved) {
          const parsed = JSON.parse(saved) as Record<string, unknown>;
          if (parsed && typeof parsed === 'object') {
            const sanitized: Record<string, number> = {};
            for (const [k, v] of Object.entries(parsed)) {
              if (typeof v === 'number' && Number.isFinite(v)) {
                sanitized[k] = v;
              }
            }
            this.lastReadMessagesMap.set(sanitized);
          }
        }
      } catch {
        // ignore localStorage errors
      }
    }

    const firstPart = this.store.participants()[0];
    const secondPart = this.store.participants()[1];
    if (firstPart) {
      this.wishForm.patchValue({ participantId: firstPart.id });
      this.exclusionForm.patchValue({
        giverId: firstPart.id,
        excludedId: secondPart?.id ?? '',
      });
      this.forcedMatchForm.patchValue({
        giverId: firstPart.id,
        forcedReceiverId: secondPart?.id ?? '',
      });
    }
  }

  // --- RGPD, Aide (Mode d'emploi / FAQ) & Consentement Cookies / Stockage local ---
  openHelpModal(tab: 'guide' | 'faq' = 'guide'): void {
    this.activeHelpTab.set(tab);
    this.showHelpModal.set(true);
  }

  closeHelpModal(): void {
    this.showHelpModal.set(false);
  }

  setHelpTab(tab: 'guide' | 'faq'): void {
    this.activeHelpTab.set(tab);
  }

  toggleFaqItem(index: number): void {
    this.expandedFaqIndex.update((current) => (current === index ? null : index));
  }

  openRgpdModal(): void {
    this.showRgpdModal.set(true);
  }

  closeRgpdModal(): void {
    this.showRgpdModal.set(false);
  }

  openCookiePreferences(): void {
    this.showCookieBanner.set(true);
  }

  closeCookieBannerIfSaved(): void {
    if (this.cookieConsentChoice() !== null) {
      this.showCookieBanner.set(false);
    }
  }

  saveCookieConsent(choice: 'accepted' | 'essential'): void {
    this.cookieConsentChoice.set(choice);
    this.showCookieBanner.set(false);
    if (this.isBrowser) {
      try {
        const now = new Date();
        const expiresAt = new Date(now.getTime());
        expiresAt.setMonth(expiresAt.getMonth() + 3);
        window.localStorage.setItem(
          this.cookieConsentStorageKey,
          JSON.stringify({
            choice,
            savedAt: now.toISOString(),
            expiresAt: expiresAt.toISOString(),
          })
        );
      } catch {
        // Ignorer si le stockage local est bloqué par le navigateur
      }
    }
    this.store.showToast('Préférences de confidentialité enregistrées (durée 3 mois).');
  }

  private loadCookieConsent(): void {
    if (!this.isBrowser) return;
    try {
      const raw = window.localStorage.getItem(this.cookieConsentStorageKey);
      if (!raw) {
        this.showCookieBanner.set(true);
        return;
      }
      const parsed = JSON.parse(raw) as {
        choice?: unknown;
        expiresAt?: unknown;
      };
      const expiresMs =
        typeof parsed.expiresAt === 'string' ? Date.parse(parsed.expiresAt) : Number.NaN;
      if (
        (parsed.choice === 'accepted' || parsed.choice === 'essential') &&
        !Number.isNaN(expiresMs) &&
        Date.now() < expiresMs
      ) {
        this.cookieConsentChoice.set(parsed.choice);
        this.showCookieBanner.set(false);
      } else {
        window.localStorage.removeItem(this.cookieConsentStorageKey);
        this.cookieConsentChoice.set(null);
        this.showCookieBanner.set(true);
      }
    } catch {
      this.showCookieBanner.set(true);
    }
  }

  // --- Gestion de l'authentification Organisateur ---
  openAuthModal(tab: 'signin' | 'register' = 'signin'): void {
    this.authTab.set(tab);
    this.showForgotPassword.set(false);
    this.showAuthModal.set(true);
    this.store.errorBanner.set(null);
  }

  closeAuthModal(): void {
    this.showAuthModal.set(false);
    this.showForgotPassword.set(false);
  }

  setAuthTab(tab: 'signin' | 'register'): void {
    this.authTab.set(tab);
    this.showForgotPassword.set(false);
    this.store.errorBanner.set(null);
  }

  async handleGoogleSSO(): Promise<void> {
    this.isSubmittingAuth.set(true);
    try {
      await this.store.signInWithGoogle();
      if (this.store.isCloudConnected()) {
        this.closeAuthModal();
      }
    } finally {
      this.isSubmittingAuth.set(false);
    }
  }

  async submitSignInEmail(): Promise<void> {
    if (this.authEmailForm.invalid) return;
    this.isSubmittingAuth.set(true);
    const { email, password } = this.authEmailForm.getRawValue();
    try {
      const success = await this.store.signInWithEmail(email, password);
      if (success) {
        this.closeAuthModal();
        this.authEmailForm.reset();
      }
    } finally {
      this.isSubmittingAuth.set(false);
    }
  }

  async submitRegisterEmail(): Promise<void> {
    if (this.authRegisterForm.invalid) return;
    this.isSubmittingAuth.set(true);
    const { name, email, password } = this.authRegisterForm.getRawValue();
    try {
      const success = await this.store.registerWithEmail(email, password, name);
      if (success) {
        this.closeAuthModal();
        this.authRegisterForm.reset();
      }
    } finally {
      this.isSubmittingAuth.set(false);
    }
  }

  async submitForgotPassword(): Promise<void> {
    if (this.forgotPasswordForm.invalid) return;
    this.isSubmittingAuth.set(true);
    const { email } = this.forgotPasswordForm.getRawValue();
    try {
      const success = await this.store.sendPasswordReset(email);
      if (success) {
        this.showForgotPassword.set(false);
        this.forgotPasswordForm.reset();
      }
    } finally {
      this.isSubmittingAuth.set(false);
    }
  }

  // --- Gestion des règles de tirage forcé (Organisateur uniquement) ---
  async submitForcedAssignment(): Promise<void> {
    if (this.forcedMatchForm.invalid) return;
    const { giverId, forcedReceiverId } = this.forcedMatchForm.getRawValue();
    if (!giverId || !forcedReceiverId || giverId === forcedReceiverId) {
      this.store.showToast('Veuillez sélectionner deux participants différents.');
      return;
    }
    await this.store.setForcedAssignment(giverId, forcedReceiverId);
  }

  async removeForcedAssignment(giverId: string): Promise<void> {
    await this.store.removeForcedAssignment(giverId);
  }

  setSection(section: ActiveSection): void {
    this.activeSection.set(section);
    if (section === 'messages') {
      const me = this.unlockedParticipant();
      if (me) {
        const maxIncoming = this.incomingMessagesForUnlocked().reduce(
          (max, m) => Math.max(max, this.getMessageTimestamp(m)),
          0
        );
        this.markMessagesAsReadFor(me, maxIncoming);
      }
    }
  }

  onImageError(key: string): void {
    this.brokenImages.update((prev) => ({ ...prev, [key]: true }));
  }

  onEventChange(event: Event): void {
    const select = event.target as HTMLSelectElement | null;
    if (select && select.value) {
      this.store.selectEvent(select.value);
      this.isEditingEventHeader.set(false);
      this.isEditingEventPhoto.set(false);
      this.photoEditorError.set(null);
      this.brokenImages.update((prev) => ({ ...prev, hero: false }));
      this.unlockedParticipantId.set(null);
      this.selectedParticipantForPin.set(null);
    }
  }

  startEditEventPhoto(evt: SecretSantaEvent): void {
    if (!this.canEditActiveEvent()) return;
    const current = sanitizeCoverImageUrl(evt.coverImageUrl) ?? '';
    this.draftPhotoUrl.set(current);
    this.editEventPhotoForm.setValue({
      imageUrl: current.startsWith('https://') ? current : '',
    });
    this.photoEditorError.set(null);
    this.isEditingEventPhoto.set(true);
  }

  cancelEditEventPhoto(): void {
    this.isEditingEventPhoto.set(false);
    this.photoEditorError.set(null);
  }

  selectPhotoPreset(url: string): void {
    const safeUrl = sanitizeCoverImageUrl(url);
    if (safeUrl === null) return;
    this.draftPhotoUrl.set(safeUrl === this.heroImageUrl ? '' : safeUrl);
    this.editEventPhotoForm.setValue({ imageUrl: '' });
    this.photoEditorError.set(null);
  }

  resetDraftPhotoToDefault(): void {
    this.draftPhotoUrl.set('');
    this.editEventPhotoForm.setValue({ imageUrl: '' });
    this.photoEditorError.set(null);
  }

  onPhotoUrlInputChange(): void {
    const raw = this.editEventPhotoForm.controls.imageUrl.value.trim();
    if (!raw) {
      this.photoEditorError.set(null);
      if (this.draftPhotoUrl().startsWith('https://')) {
        this.draftPhotoUrl.set('');
      }
      return;
    }
    const safeUrl = sanitizeCoverImageUrl(raw);
    if (!safeUrl || !safeUrl.startsWith('https://')) {
      this.photoEditorError.set('Veuillez saisir une adresse HTTPS valide (ex. https://...).');
      return;
    }
    this.photoEditorError.set(null);
    this.draftPhotoUrl.set(safeUrl);
  }

  async onWorkshopPhotoFileSelected(event: Event): Promise<void> {
    if (!this.isBrowser) return;
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;

    // Réinitialiser la valeur pour permettre de re-sélectionner le même fichier
    if (input) {
      input.value = '';
    }

    const allowedMimeTypes = new Set(['image/jpeg', 'image/png', 'image/webp']);
    if (!allowedMimeTypes.has(file.type)) {
      this.photoEditorError.set('Format non supporté : choisissez un fichier JPEG, PNG ou WebP.');
      return;
    }

    if (file.size > 8 * 1024 * 1024) {
      this.photoEditorError.set('Le fichier est trop volumineux (8 Mo maximum).');
      return;
    }

    this.isProcessingPhotoFile.set(true);
    this.photoEditorError.set(null);
    const objectUrl = URL.createObjectURL(file);

    try {
      const encodedJpeg = await this.compressImageToSafeJpegDataUrl(objectUrl);
      if (!encodedJpeg) {
        this.photoEditorError.set("Impossible d'optimiser cette image. Essayez un autre fichier.");
        return;
      }
      this.draftPhotoUrl.set(encodedJpeg);
      this.editEventPhotoForm.setValue({ imageUrl: '' });
    } catch {
      this.photoEditorError.set("Impossible de lire ce fichier image.");
    } finally {
      URL.revokeObjectURL(objectUrl);
      this.isProcessingPhotoFile.set(false);
    }
  }

  private compressImageToSafeJpegDataUrl(objectUrl: string): Promise<string | null> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        try {
          const maxWidth = 960;
          const maxHeight = 720;
          let targetW = img.naturalWidth || 800;
          let targetH = img.naturalHeight || 600;
          const ratio = Math.min(maxWidth / targetW, maxHeight / targetH, 1);
          targetW = Math.max(1, Math.round(targetW * ratio));
          targetH = Math.max(1, Math.round(targetH * ratio));

          const canvas = document.createElement('canvas');
          canvas.width = targetW;
          canvas.height = targetH;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            resolve(null);
            return;
          }

          // Fond chaud pour les PNG transparents et ré-encodage complet (supprime les métadonnées EXIF)
          ctx.fillStyle = '#2C1810';
          ctx.fillRect(0, 0, targetW, targetH);
          ctx.drawImage(img, 0, 0, targetW, targetH);

          const qualities = [0.8, 0.7, 0.58, 0.45];
          for (const quality of qualities) {
            const dataUrl = canvas.toDataURL('image/jpeg', quality);
            const verified = sanitizeCoverImageUrl(dataUrl);
            if (verified) {
              resolve(verified);
              return;
            }
          }
          resolve(null);
        } catch {
          resolve(null);
        }
      };
      img.onerror = () => resolve(null);
      img.src = objectUrl;
    });
  }

  async submitEditEventPhoto(): Promise<void> {
    const evt = this.store.activeEvent();
    if (!evt || !this.canEditActiveEvent() || this.isProcessingPhotoFile()) return;

    const typedUrl = this.editEventPhotoForm.controls.imageUrl.value.trim();
    let candidate = this.draftPhotoUrl();
    if (typedUrl) {
      const safeTyped = sanitizeCoverImageUrl(typedUrl);
      if (!safeTyped || !safeTyped.startsWith('https://')) {
        this.photoEditorError.set('Veuillez saisir une adresse HTTPS valide (ex. https://...).');
        return;
      }
      candidate = safeTyped;
    }

    this.isSavingEventPhoto.set(true);
    try {
      const ok = await this.store.updateEventCoverImage(evt.id, candidate);
      if (ok) {
        this.brokenImages.update((prev) => ({ ...prev, hero: false }));
        this.isEditingEventPhoto.set(false);
        this.photoEditorError.set(null);
      }
    } finally {
      this.isSavingEventPhoto.set(false);
    }
  }

  startEditEventHeader(evt: SecretSantaEvent): void {
    if (!this.canEditActiveEvent()) return;
    this.editEventHeaderForm.setValue({
      title: evt.title,
      subtitle: evt.subtitle ?? '',
    });
    this.editEventHeaderForm.markAsPristine();
    this.isEditingEventHeader.set(true);
  }

  cancelEditEventHeader(): void {
    this.isEditingEventHeader.set(false);
  }

  async submitEditEventHeader(): Promise<void> {
    const evt = this.store.activeEvent();
    if (!evt || !this.canEditActiveEvent()) return;
    if (this.editEventHeaderForm.invalid) {
      this.editEventHeaderForm.markAllAsTouched();
      return;
    }
    const { title, subtitle } = this.editEventHeaderForm.getRawValue();
    this.isSavingEventHeader.set(true);
    try {
      const ok = await this.store.updateEventHeader(evt.id, { title, subtitle });
      if (ok) {
        this.isEditingEventHeader.set(false);
      }
    } finally {
      this.isSavingEventHeader.set(false);
    }
  }

  openNewEventModal(): void {
    this.showNewEventModal.set(true);
  }

  closeNewEventModal(): void {
    this.showNewEventModal.set(false);
  }

  async submitNewEvent(): Promise<void> {
    if (this.newEventForm.invalid) return;
    const val = this.newEventForm.getRawValue();
    await this.store.createEvent({
      title: val.title,
      subtitle: val.subtitle,
      eventDate: val.eventDate,
      location: val.location,
      budget: Number(val.budget),
    });
    this.showNewEventModal.set(false);
    this.unlockedParticipantId.set(null);
    this.activeSection.set('workshop');
  }

  confirmDeleteEvent(evt: SecretSantaEvent): void {
    this.eventToDelete.set(evt);
  }

  cancelDeleteEvent(): void {
    this.eventToDelete.set(null);
  }

  async executeDeleteEvent(eventId: string): Promise<void> {
    this.isDeletingEvent.set(true);
    try {
      const success = await this.store.deleteEvent(eventId);
      if (success) {
        this.eventToDelete.set(null);
        this.unlockedParticipantId.set(null);
        this.selectedParticipantForPin.set(null);
      }
    } finally {
      this.isDeletingEvent.set(false);
    }
  }

  async submitAddParticipant(): Promise<void> {
    if (this.participantForm.invalid) return;
    const val = this.participantForm.getRawValue();
    await this.store.addParticipant({
      name: val.name,
      roleNote: val.roleNote,
    });
    this.participantForm.reset({
      name: '',
      roleNote: '',
    });
  }

  async submitExclusionRule(): Promise<void> {
    if (this.exclusionForm.invalid) return;
    const val = this.exclusionForm.getRawValue();
    if (!val.giverId || !val.excludedId || val.giverId === val.excludedId) {
      this.store.showToast('Veuillez choisir deux participants différents.');
      return;
    }
    await this.store.toggleExclusionRule(val.giverId, val.excludedId, val.bidirectional);
  }

  async removeExclusionPair(giverId: string, excludedId: string, isMutual: boolean): Promise<void> {
    await this.store.toggleExclusionRule(giverId, excludedId, isMutual);
  }

  async handleExecuteDraw(): Promise<void> {
    const ok = await this.store.executeSecretDraw();
    if (ok) {
      this.unlockedParticipantId.set(null);
      this.selectedParticipantForPin.set(null);
    }
  }

  openPinModal(participant: Participant): void {
    this.pinError.set(null);
    if (this.unlockedParticipantId() === participant.id) {
      this.selectedParticipantForPin.set(null);
      return;
    }
    this.selectedParticipantForPin.set(participant);
    this.pinUnlockForm.reset({ pinCode: '' });
  }

  closePinModal(): void {
    this.selectedParticipantForPin.set(null);
    this.pinError.set(null);
  }

  fillDemoPin(pin: string): void {
    this.pinUnlockForm.patchValue({ pinCode: pin });
  }

  async submitPinUnlock(): Promise<void> {
    const target = this.selectedParticipantForPin();
    if (!target || this.pinUnlockForm.invalid) return;

    const enteredPin = this.pinUnlockForm.getRawValue().pinCode.trim();
    if (enteredPin !== target.pinCode) {
      this.pinError.set('Code PIN incorrect. Vérifiez votre code personnel à 4 chiffres.');
      return;
    }

    this.pinError.set(null);
    this.unlockedParticipantId.set(target.id);
    this.selectedParticipantForPin.set(null);
    this.changePinForm.patchValue({ newPinCode: target.pinCode });
    this.wishForm.patchValue({ participantId: target.id });
    await this.store.markRevealed(target.id);
  }

  lockCurrentSession(): void {
    this.unlockedParticipantId.set(null);
    this.selectedParticipantForPin.set(null);
    this.wishForm.patchValue({ participantId: this.store.participants()[0]?.id ?? '' });
    this.store.showToast('Enveloppe secrète refermée et verrouillée.');
  }

  async submitChangePin(): Promise<void> {
    const me = this.unlockedParticipant();
    if (!me || this.changePinForm.invalid) return;
    const nextPin = this.changePinForm.getRawValue().newPinCode.trim();
    await this.store.markRevealed(me.id, nextPin);
    this.store.showToast(`Votre nouveau code PIN (${nextPin}) est enregistré.`);
  }

  copySecretParticipantLink(participant: Participant): void {
    if (!this.isBrowser) return;
    const baseUrl = window.location.origin + window.location.pathname;
    const evtId = this.store.activeEvent()?.id ?? '';
    const link = `${baseUrl}?event=${encodeURIComponent(evtId)}&participant=${encodeURIComponent(participant.id)}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      void navigator.clipboard.writeText(link);
    }
    this.store.showToast(`Lien individuel de ${participant.name} copié dans le presse-papiers !`);
  }

  copyAllSecretParticipantLinks(): void {
    if (!this.isBrowser) return;
    const evt = this.store.activeEvent();
    const participants = this.store.participants();
    if (!evt || participants.length === 0) return;

    const baseUrl = window.location.origin + window.location.pathname;
    const evtId = evt.id;

    const lines = [
      `🎅 Secret Santa : ${evt.title}`,
      `Voici les liens secrets d'accès individuels pour chaque participant (je vous envoie votre code PIN en privé) :\n`,
      ...participants.map((p) => {
        const link = `${baseUrl}?event=${encodeURIComponent(evtId)}&participant=${encodeURIComponent(p.id)}`;
        return `• ${p.name} : ${link}`;
      }),
      '',
      `📖 Mode d'emploi du Participant (sans compte) :`,
      `1. Ouvrir son lien secret : cliquez simplement sur votre lien ci-dessus (aucune inscription demandée).`,
      `2. Déverrouiller sa mission : saisissez le code PIN à 4 chiffres reçu en privé pour découvrir votre destinataire, le budget et ses envies. Vous pouvez ensuite personnaliser votre PIN et reverrouiller votre enveloppe.`,
      `3. Mettre à jour son cadeau : indiquez votre progression (En réflexion, Acheté, Emballé, Prêt !) pour informer le groupe sans dévoiler votre identité.`,
      `4. Compléter sa liste & discuter : ajoutez vos souhaits dans « Listes de Souhaits / Idées » et posez des questions anonymes à votre cible ou répondez à votre Père Noël dans « Poste Anonyme ».`,
    ];

    const fullText = lines.join('\n');
    if (navigator.clipboard && navigator.clipboard.writeText) {
      void navigator.clipboard.writeText(fullText);
    }
    this.store.showToast(
      `Tous les liens secrets (${participants.length}) et le mode d'emploi ont été copiés dans le presse-papiers !`
    );
  }

  toggleShowAllPinCodes(): void {
    this.showAllPinCodes.update((v) => !v);
  }

  copyPinToClipboard(participant: Participant): void {
    if (!this.isBrowser) return;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      void navigator.clipboard.writeText(`code PIN: ${participant.pinCode}`);
    }
    this.transmittedPinMap.update((map) => ({ ...map, [participant.id]: true }));
    this.store.showToast(`Code PIN de ${participant.name} (${participant.pinCode}) copié / envoyé !`);
  }

  resetTransmittedPins(): void {
    this.transmittedPinMap.set({});
    this.store.showToast("Statuts de transmission réinitialisés.");
  }

  copyEventLink(): void {
    if (!this.isBrowser) return;
    const baseUrl = window.location.origin + window.location.pathname;
    const evtId = this.store.activeEvent()?.id ?? '';
    const link = `${baseUrl}?event=${encodeURIComponent(evtId)}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      void navigator.clipboard.writeText(link);
    }
    this.store.showToast("Lien d'accès à cet atelier copié dans le presse-papiers !");
  }

  async setMyGiftStatus(status: GiftStatus): Promise<void> {
    const me = this.unlockedParticipant();
    if (!me) return;
    await this.store.updateGiftStatus(me.id, status);
  }

  async submitWishItem(): Promise<void> {
    const unlocked = this.unlockedParticipant();
    if (this.store.isGuestMode() && !unlocked) {
      this.store.showToast("Déverrouillez d'abord votre enveloppe avec votre code PIN.");
      return;
    }

    if (this.wishForm.invalid) return;
    const val = this.wishForm.getRawValue();
    const participantId = unlocked
      ? unlocked.id
      : val.participantId || this.store.participants()[0]?.id || '';
    if (!participantId) return;

    await this.store.addWishItem({
      participantId,
      title: val.title,
      details: val.details,
      linkUrl: val.linkUrl,
      estimatedPrice: Number(val.estimatedPrice),
      priority: val.priority,
    });

    this.wishForm.patchValue({
      title: '',
      details: '',
      linkUrl: '',
      estimatedPrice: 25,
      priority: 'high',
    });
  }

  useQuickPrompt(text: string): void {
    this.messageForm.patchValue({ content: text });
  }

  async submitAnonymousMessage(): Promise<void> {
    const me = this.unlockedParticipant();
    if (!me || this.messageForm.invalid) return;

    const channel = this.activeChatChannel();
    const targetParticipantId = channel === 'to_target' ? me.assignedToId : me.id;
    const senderRole: AnonymousSenderRole = channel === 'to_target' ? 'santa' : 'recipient';

    if (!targetParticipantId) {
      this.store.showToast('Effectuez d’abord le tirage au sort pour discuter avec votre cible.');
      return;
    }

    const content = this.messageForm.getRawValue().content;
    await this.store.sendAnonymousMessage({
      targetParticipantId,
      senderRole,
      content,
    });
    this.messageForm.reset({ content: '' });
  }

  getParticipantName(participantId: string): string {
    return (
      this.store.participants().find((p) => p.id === participantId)?.name ?? 'Participant mystère'
    );
  }

  getParticipantRoleNote(participantId: string): string {
    return (
      this.store.participants().find((p) => p.id === participantId)?.roleNote?.trim() ?? ''
    );
  }

  getParticipantInitials(name: string): string {
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
    }
    return name.slice(0, 2).toUpperCase();
  }

  getGiftStatusLabel(status: GiftStatus): string {
    switch (status) {
      case 'idea':
        return 'En réflexion';
      case 'bought':
        return 'Cadeau acheté';
      case 'wrapped':
        return 'Emballé';
      case 'ready':
        return 'Prêt sous le sapin';
    }
  }

  getPriorityLabel(priority: WishPriority): string {
    switch (priority) {
      case 'dream':
        return 'Rêve absolu';
      case 'high':
        return 'Coup de cœur';
      case 'normal':
        return 'Idée classique';
    }
  }

  formatEventDate(isoDate: string): string {
    if (!isoDate) return '';
    const parsed = Date.parse(isoDate);
    if (Number.isNaN(parsed)) return isoDate;
    return new Intl.DateTimeFormat('fr-FR', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(new Date(parsed));
  }

  formatMessageTime(isoDate?: string): string {
    if (!isoDate) return 'À l’instant';
    const parsed = Date.parse(isoDate);
    if (Number.isNaN(parsed)) return 'À l’instant';
    return new Intl.DateTimeFormat('fr-FR', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(parsed));
  }
}
