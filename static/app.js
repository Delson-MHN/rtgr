// ─── STATE MANAGEMENT ───────────────────────────────────────────────────
let state = {
    currentChatId: null,
    chats: {}, // format: { chat_id: { title: string, messages: [ { role, content, timestamp, is_pinned } ], is_pinned } }
    provider: 'gemini',
    systemPrompt: '',
    apiKeys: {
        claude: '',
        gemini: '',
        groq: ''
    },
    envKeysStatus: {
        claude: false,
        gemini: false,
        groq: false
    },
    authConfig: {
        firebaseApiKey: 'AIzaSyCSJyzkA1a0k66AsdUK0PRVef7mLVJSKTg',
        firebaseAuthDomain: 'uiiu-a1aca.firebaseapp.com',
        supabaseUrl: 'https://ytcxmuoxwecrbuxwpnzi.supabase.co',
        supabaseKey: 'sb_publishable_GmtSFFle9Uk-g06ojqf6YA_ZEpJUaP8'
    },
    attachedFile: null, // format: { name, type, data: "base64" }
    theme: 'dark',
    isLoggedIn: false,
    user: null, // format: { email, phone, name, provider }
    isSending: false,
    webSearchEnabled: false,
    memoryStats: {
        total_conversations: 0,
        total_messages: 0,
        db_size: '0 B'
    }
};

// instances d'authentification réelles
let firebaseAuthInstance = null;
let supabaseClientInstance = null;

// OTP state variables
let otpTimerInterval = null;
let otpPhoneNumber = '';

// ─── INITIALIZATION ON PAGE LOAD ───────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
    // 1. Initialiser les icônes Lucide
    lucide.createIcons();

    // 2. Charger le thème et l'appliquer
    const savedTheme = localStorage.getItem('omnibot_theme') || 'dark';
    applyTheme(savedTheme);

    // 3. Charger la config auth stockée dans le localStorage
    loadAuthConfig();

    // 4. Initialiser les SDKs réels si configurés
    initRealAuthSDKs();

    // 5. Charger la session utilisateur s'il y en a une active
    loadUserSession();

    // 6. Charger l'historique depuis localStorage
    loadLocalHistory();

    // 7. Verifier le statut des cles API cote serveur (.env)
    checkServerKeysStatus();

    // 8. Synchroniser l'historique avec la base de donnees
    syncHistoryToServer();

    // 9. Charger les stats memoire
    loadMemoryStats();

    // 10. Configurer les ecouteurs d'evenements
    setupEventListeners();
});

// ─── INITIALISATION AUTH SDK ──────────────────────────────────────────
function initRealAuthSDKs() {
    const config = state.authConfig;
    
    // Initialiser Firebase
    if (config.firebaseApiKey && config.firebaseAuthDomain) {
        try {
            if (typeof firebase !== 'undefined') {
                if (firebase.apps.length === 0) {
                    firebase.initializeApp({
                        apiKey: config.firebaseApiKey,
                        authDomain: config.firebaseAuthDomain
                    });
                }
                firebaseAuthInstance = firebase.auth();
                console.log("[Auth] SDK Firebase initialisé avec succès.");
            }
        } catch (e) {
            console.error("[Auth] Échec initialisation Firebase:", e);
        }
    } else {
        firebaseAuthInstance = null;
    }

    // Initialiser Supabase
    if (config.supabaseUrl && config.supabaseKey) {
        try {
            if (typeof supabase !== 'undefined') {
                supabaseClientInstance = supabase.createClient(config.supabaseUrl, config.supabaseKey);
                console.log("[Auth] SDK Supabase initialisé avec succès.");
            }
        } catch (e) {
            console.error("[Auth] Échec initialisation Supabase:", e);
        }
    } else {
        supabaseClientInstance = null;
    }
}

function loadAuthConfig() {
    // Les configurations Firebase et Supabase sont pré-remplies dans le code.
    state.authConfig = {
        firebaseApiKey: 'AIzaSyCSJyzkA1a0k66AsdUK0PRVef7mLVJSKTg',
        firebaseAuthDomain: 'uiiu-a1aca.firebaseapp.com',
        supabaseUrl: 'https://ytcxmuoxwecrbuxwpnzi.supabase.co',
        supabaseKey: 'sb_publishable_GmtSFFle9Uk-g06ojqf6YA_ZEpJUaP8'
    };
    saveAuthConfig();
}

function saveAuthConfig() {
    localStorage.setItem('omnibot_auth_config', JSON.stringify(state.authConfig));
}

function loadUserSession() {
    const saved = localStorage.getItem('omnibot_user_session');
    if (saved) {
        try {
            const data = JSON.parse(saved);
            state.isLoggedIn = true;
            state.user = data;
            updateLoginUI();
        } catch (e) {
            console.error("[Session] Erreur lecture session :", e);
        }
    }
}

// ─── EVENT LISTENERS ───────────────────────────────────────────────────
function setupEventListeners() {
    // Écran d'accueil
    document.getElementById('btn-commencer').addEventListener('click', () => {
        const landing = document.getElementById('landing-screen');
        landing.classList.add('fade-out');
        setTimeout(() => {
            landing.classList.add('hidden');
            document.getElementById('app-screen').classList.remove('hidden');
            // Créer une première conversation si aucune n'existe
            if (Object.keys(state.chats).length === 0) {
                createNewChat();
            } else {
                // Sélectionner le chat le plus récent (en tenant compte de l'épinglage)
                const sortedIds = getSortedChatIds();
                selectChat(sortedIds[0]);
            }
        }, 500);
    });

    // Nouveau chat
    document.getElementById('btn-new-chat').addEventListener('click', createNewChat);

    // Envoi de message
    document.getElementById('btn-send-message').addEventListener('click', handleSendMessage);
    document.getElementById('chat-input').addEventListener('keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            handleSendMessage();
        }
    });

    // Auto-resize du textarea
    document.getElementById('chat-input').addEventListener('input', (e) => {
        e.target.style.height = 'auto';
        e.target.style.height = Math.min(e.target.scrollHeight, 120) + 'px';
    });

    // Changement de Provider/Modèle
    const providerSelect = document.getElementById('provider-select');
    providerSelect.addEventListener('change', (e) => {
        state.provider = e.target.value;
        updateProviderUI();
    });

    // Sélection de thème
    const themeSelect = document.getElementById('theme-select');
    if (themeSelect) {
        themeSelect.addEventListener('change', (e) => {
            applyTheme(e.target.value);
        });
    }

    // Clics sur les boutons de thème en colonne
    document.querySelectorAll('.theme-option-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            applyTheme(btn.getAttribute('data-theme'));
        });
    });

    // Gestion du clic trombone pour ajout de fichier
    const fileUploadBtn = document.getElementById('btn-upload-file');
    const fileUploadInput = document.getElementById('file-upload-input');
    
    if (fileUploadBtn && fileUploadInput) {
        fileUploadBtn.addEventListener('click', () => {
            fileUploadInput.click();
        });

        fileUploadInput.addEventListener('change', handleFileSelected);
    }

    // Modale Connexion
    const loginBtn = document.getElementById('btn-login-header');
    const loginModal = document.getElementById('login-modal');
    const closeLoginBtn = loginModal.querySelector('.btn-close-modal');

    loginBtn.addEventListener('click', () => {
        resetOtpForm();
        loginModal.classList.remove('hidden');
    });
    closeLoginBtn.addEventListener('click', () => loginModal.classList.add('hidden'));

    // Fermer les modales en cliquant sur l'overlay
    loginModal.addEventListener('click', (e) => {
        if (e.target === loginModal) loginModal.classList.add('hidden');
    });

    // Switch onglets de connexion
    const authTabs = loginModal.querySelectorAll('.auth-tab');
    authTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            authTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            
            const targetTab = tab.getAttribute('data-tab');
            loginModal.querySelectorAll('.auth-tab-content').forEach(content => {
                content.classList.remove('active');
            });
            loginModal.querySelector(`#tab-content-${targetTab}`).classList.add('active');
        });
    });

    // Soumission Formulaire Supabase (Email/Mdp)
    const supabaseForm = document.getElementById('supabase-login-form');
    if (supabaseForm) {
        document.getElementById('btn-supabase-signin').addEventListener('click', async (e) => {
            e.preventDefault();
            const email = document.getElementById('login-email').value.trim();
            const password = document.getElementById('login-password').value;
            if (!email || !password) {
                alert("Veuillez remplir tous les champs.");
                return;
            }
            await handleSupabaseSignIn(email, password);
        });

        document.getElementById('btn-supabase-signup').addEventListener('click', async (e) => {
            e.preventDefault();
            const email = document.getElementById('login-email').value.trim();
            const password = document.getElementById('login-password').value;
            if (!email || !password) {
                alert("Veuillez remplir tous les champs.");
                return;
            }
            await handleSupabaseSignUp(email, password);
        });
    }

    // Connexion Google (Firebase)
    const googleLoginBtn = document.getElementById('btn-google-login');
    if (googleLoginBtn) {
        googleLoginBtn.addEventListener('click', async () => {
            await handleGoogleLogin();
        });
    }

    // Gestion OTP (NestJS)
    const otpRequestBtn = document.getElementById('btn-otp-request');
    const otpVerifyBtn = document.getElementById('btn-otp-verify');
    const otpBackBtn = document.getElementById('btn-otp-back');

    if (otpRequestBtn) {
        otpRequestBtn.addEventListener('click', async () => {
            const phone = document.getElementById('otp-phone').value.trim();
            if (!phone) {
                alert("Veuillez entrer un numéro de téléphone valide.");
                return;
            }
            await requestOTP(phone);
        });
    }

    if (otpVerifyBtn) {
        otpVerifyBtn.addEventListener('click', async () => {
            const code = document.getElementById('otp-code').value.trim();
            if (code.length !== 6 || isNaN(code)) {
                alert("Le code OTP doit comporter 6 chiffres.");
                return;
            }
            await verifyOTP(code);
        });
    }

    if (otpBackBtn) {
        otpBackBtn.addEventListener('click', () => {
            resetOtpForm();
        });
    }

    // Deconnexion
    document.getElementById('btn-logout').addEventListener('click', () => {
        state.isLoggedIn = false;
        state.user = null;
        localStorage.removeItem('omnibot_user_session');
        updateLoginUI();
    });

    // Modale Paramètres API
    const settingsBtn = document.getElementById('btn-open-settings');
    const settingsModal = document.getElementById('settings-modal');
    const closeSettingsBtn = settingsModal.querySelector('.btn-close-settings');

    settingsBtn.addEventListener('click', () => {
        fillSettingsInputs();
        settingsModal.classList.remove('hidden');
    });
    closeSettingsBtn.addEventListener('click', () => settingsModal.classList.add('hidden'));

    // Fermer la modale settings en cliquant sur l'overlay
    settingsModal.addEventListener('click', (e) => {
        if (e.target === settingsModal) settingsModal.classList.add('hidden');
    });

    document.getElementById('btn-save-keys').addEventListener('click', saveKeysToServer);

    document.getElementById('btn-clear-keys').addEventListener('click', () => {
        state.apiKeys = { claude: '', gemini: '', groq: '' };
        state.authConfig = {
            firebaseApiKey: 'AIzaSyCSJyzkA1a0k66AsdUK0PRVef7mLVJSKTg',
            firebaseAuthDomain: 'uiiu-a1aca.firebaseapp.com',
            supabaseUrl: 'https://ytcxmuoxwecrbuxwpnzi.supabase.co',
            supabaseKey: 'sb_publishable_GmtSFFle9Uk-g06ojqf6YA_ZEpJUaP8'
        };
        fillSettingsInputs();
        updateProviderUI();
        showSaveFeedback('Champs réinitialisés.', 'info');
    });

    // Toggle System Prompt
    const toggleSystemBtn = document.getElementById('btn-toggle-system');
    const systemPromptContent = document.getElementById('system-prompt-content');
    const chevron = toggleSystemBtn.querySelector('.chevron-icon');

    toggleSystemBtn.addEventListener('click', () => {
        const isCollapsed = systemPromptContent.classList.toggle('collapsed');
        if (isCollapsed) {
            chevron.setAttribute('data-lucide', 'chevron-down');
        } else {
            chevron.setAttribute('data-lucide', 'chevron-up');
        }
        lucide.createIcons();
    });

    // Web Search Toggle
    const webSearchCheckbox = document.getElementById('web-search-checkbox');
    if (webSearchCheckbox) {
        webSearchCheckbox.addEventListener('change', (e) => {
            state.webSearchEnabled = e.target.checked;
        });
    }

    // Mobile Sidebar Toggle
    const toggleSidebarBtn = document.getElementById('btn-toggle-sidebar');
    const closeSidebarBtn = document.getElementById('btn-close-sidebar');
    const sidebar = document.querySelector('.sidebar');

    toggleSidebarBtn.addEventListener('click', () => sidebar.classList.add('open'));
    closeSidebarBtn.addEventListener('click', () => sidebar.classList.remove('open'));
}

// ─── THÈMES ET AFFICHAGE ───────────────────────────────────────────────
function applyTheme(themeName) {
    state.theme = themeName;
    document.documentElement.className = ''; // Supprime les anciens thèmes
    if (themeName !== 'dark') {
        document.documentElement.classList.add('theme-' + themeName);
    }
    localStorage.setItem('omnibot_theme', themeName);
    const themeSelect = document.getElementById('theme-select');
    if (themeSelect) themeSelect.value = themeName;

    // Mettre à jour l'état visuel des boutons de thème
    document.querySelectorAll('.theme-option-btn').forEach(btn => {
        if (btn.getAttribute('data-theme') === themeName) {
            btn.classList.add('active');
            btn.style.borderColor = 'var(--color-primary)';
            btn.style.background = 'rgba(99, 102, 241, 0.1)';
        } else {
            btn.classList.remove('active');
            btn.style.borderColor = 'var(--border-glass)';
            btn.style.background = 'transparent';
        }
    });
}

// ─── CHAT LOGIC ────────────────────────────────────────────────────────
function createNewChat() {
    const chatId = 'chat_' + Date.now();
    state.chats[chatId] = {
        title: 'Nouveau Chat',
        is_pinned: false,
        messages: []
    };
    saveHistoryToLocal();
    renderHistoryList();
    selectChat(chatId);
}

function selectChat(chatId) {
    state.currentChatId = chatId;

    // Mettre à jour l'historique visuellement
    renderHistoryList();

    // Mettre à jour le titre
    const chat = state.chats[chatId];
    if (!chat) return;

    document.getElementById('current-chat-title').textContent = chat.title;

    // Vider le conteneur de messages
    const container = document.getElementById('messages-container');
    container.innerHTML = '';

    // Si la conversation est vide, afficher le message de bienvenue par défaut
    if (!chat.messages || chat.messages.length === 0) {
        addMessageUI('assistant',
            'Bonjour ! Je suis **OmniBot** 👋\nJe suis prêt à vous aider via **' +
            capitalize(state.provider) +
            '**. Que puis-je faire pour vous aujourd\'hui ?',
            new Date().toISOString()
        );
    } else {
        chat.messages.forEach(msg => {
            addMessageUI(msg.role, msg.content, msg.timestamp, null, msg.is_pinned);
        });
    }

    // Fermer le menu mobile si ouvert
    document.querySelector('.sidebar').classList.remove('open');
}

async function handleSendMessage() {
    if (state.isSending) return; // Empêcher les doubles envois

    const inputElement = document.getElementById('chat-input');
    const text = inputElement.value.trim();
    
    // Il faut soit du texte soit un fichier attaché
    if (!text && !state.attachedFile) return;

    state.isSending = true;

    // Vider l'input immédiatement et réinitialiser la hauteur
    inputElement.value = '';
    inputElement.style.height = 'auto';

    // Mettre à jour le titre si c'est le premier message
    const chat = state.chats[state.currentChatId];
    const isFirstMessage = !chat.messages || chat.messages.length === 0;
    
    if (isFirstMessage) {
        chat.messages = []; // protection contre les structures vides
        let titleText = text;
        if (!titleText && state.attachedFile) {
            titleText = "Fichier: " + state.attachedFile.name;
        }
        chat.title = titleText.length > 30 ? titleText.substring(0, 30) + '…' : titleText;
        document.getElementById('current-chat-title').textContent = chat.title;
    }

    // Préparer le message à afficher localement
    let displayMessage = text;
    if (state.attachedFile) {
        if (state.attachedFile.type.startsWith('image/')) {
            displayMessage = `📎 [Image jointe : ${state.attachedFile.name}]\n${text}`.strip();
        } else {
            displayMessage = `📎 [Document joint : ${state.attachedFile.name}]\n${text}`.strip();
        }
    }

    // Ajouter le message utilisateur dans l'état et dans l'UI
    const timestamp = new Date().toISOString();
    chat.messages.push({ role: 'user', content: displayMessage, timestamp: timestamp, is_pinned: false });
    addMessageUI('user', displayMessage, timestamp, null, false);

    saveHistoryToLocal();
    renderHistoryList();

    // Afficher l'indicateur de chargement
    showTypingIndicator(true);

    // Préparer le payload
    const systemPromptInput = document.getElementById('system-prompt-input').value.trim();

    // Formater l'historique (derniers 20 messages max pour le contexte)
    const historyPayload = chat.messages.slice(-21, -1).map(m => ({
        role: m.role,
        content: m.content
    }));

    // Prendre une référence locale au fichier joint puis le réinitialiser de l'état
    const filePayload = state.attachedFile;
    state.attachedFile = null;
    renderFilePreview();

    try {
        const response = await fetch('/api/chat', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: text,
                provider: state.provider,
                system_prompt: systemPromptInput,
                history: historyPayload,
                api_key: null,
                conversation_id: state.currentChatId,
                conversation_title: chat.title,
                web_search_enabled: state.webSearchEnabled,
                file: filePayload
            })
        });

        if (!response.ok) {
            let errMsg = 'Erreur lors de la requete API';
            try {
                const errData = await response.json();
                errMsg = errData.detail || errMsg;
            } catch (_) { /* ignore parse error */ }
            throw new Error(errMsg);
        }

        const data = await response.json();

        // Afficher les badges de contexte
        showContextBadges(data.memory_used, data.web_used);

        // Ajouter la reponse du bot
        const replyTimestamp = new Date().toISOString();
        chat.messages.push({
            role: 'assistant',
            content: data.reply,
            timestamp: replyTimestamp,
            is_pinned: false
        });

        addMessageUI('assistant', data.reply, replyTimestamp, data.web_results, false);
        saveHistoryToLocal();

        // Mettre a jour les stats memoire
        loadMemoryStats();

    } catch (error) {
        console.error(error);
        addMessageUI('assistant',
            '⚠️ **Erreur** : ' + escapeHtml(error.message) +
            '\n\nVérifiez votre configuration de clés API via le bouton ⚙️ Configuration API dans la barre latérale.',
            new Date().toISOString()
        );
    } finally {
        showTypingIndicator(false);
        state.isSending = false;
    }
}

function deleteChat(chatId, event) {
    if (event) event.stopPropagation();
    if (!confirm('Voulez-vous supprimer cette conversation ?')) return;

    delete state.chats[chatId];
    saveHistoryToLocal();

    // Supprimer aussi cote serveur
    fetch(`/api/conversations/${chatId}`, { method: 'DELETE' }).catch(e => console.error(e));
    loadMemoryStats();

    if (state.currentChatId === chatId) {
        const remainingKeys = Object.keys(state.chats);
        if (remainingKeys.length > 0) {
            selectChat(remainingKeys[0]);
        } else {
            createNewChat();
        }
    } else {
        renderHistoryList();
    }
}

function togglePinChat(chatId) {
    const chat = state.chats[chatId];
    if (!chat) return;
    
    chat.is_pinned = !chat.is_pinned;
    saveHistoryToLocal();
    renderHistoryList();

    fetch(`/api/conversations/${chatId}/pin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ is_pinned: chat.is_pinned })
    }).catch(err => console.error('[Pin Chat] Erreur serveur :', err));
}

function copyChatTranscript(chatId, button) {
    const chat = state.chats[chatId];
    if (!chat || !chat.messages || chat.messages.length === 0) return;
    
    let mdText = `# Conversation : ${chat.title}\n\n`;
    chat.messages.forEach(m => {
        const sender = m.role === 'user' ? 'Utilisateur' : 'OmniBot';
        mdText += `**${sender}** : ${m.content}\n\n`;
    });

    navigator.clipboard.writeText(mdText).then(() => {
        const originalHTML = button.innerHTML;
        button.innerHTML = '<i data-lucide="check" style="width:13px;height:13px;color:var(--color-green)"></i>';
        lucide.createIcons();
        setTimeout(() => {
            button.innerHTML = originalHTML;
            lucide.createIcons();
        }, 2000);
    }).catch(err => console.error('[Copy Chat] Erreur :', err));
}

function togglePinMessage(chatId, timestamp, wrapper, text) {
    const chat = state.chats[chatId];
    if (!chat) return;
    
    const msg = chat.messages.find(m => m.timestamp === timestamp || (m.content === text && m.timestamp === timestamp));
    if (!msg) return;
    
    msg.is_pinned = !msg.is_pinned;
    saveHistoryToLocal();
    
    const pinBtn = wrapper.querySelector('.pin-msg-btn');
    const bubble = wrapper.querySelector('.message-bubble');
    
    if (msg.is_pinned) {
        wrapper.classList.add('pinned-msg');
        pinBtn.classList.add('pinned');
        pinBtn.innerHTML = '<i data-lucide="pin-off" style="width:12px;height:12px"></i> Désépingler';
        pinBtn.title = 'Désépingler';
        
        if (!bubble.querySelector('.pinned-badge')) {
            const badge = document.createElement('div');
            badge.className = 'pinned-badge';
            badge.innerHTML = '<i data-lucide="pin" style="width:10px;height:10px"></i> Important';
            bubble.insertBefore(badge, bubble.firstChild);
        }
    } else {
        wrapper.classList.remove('pinned-msg');
        pinBtn.classList.remove('pinned');
        pinBtn.innerHTML = '<i data-lucide="pin" style="width:12px;height:12px"></i> Épingler';
        pinBtn.title = 'Épingler';
        
        const badge = bubble.querySelector('.pinned-badge');
        if (badge) badge.remove();
    }
    
    lucide.createIcons();

    fetch('/api/messages/pin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            conversation_id: chatId,
            timestamp: timestamp,
            is_pinned: msg.is_pinned
        })
    }).catch(err => console.error('[Pin Msg] Erreur serveur :', err));
}

// ─── FILE UPLOAD PROCESSING ────────────────────────────────────────────
function handleFileSelected(e) {
    const file = e.target.files[0];
    if (!file) return;

    // Limiter la taille des fichiers à 8 Mo pour éviter les ralentissements réseau
    if (file.size > 8 * 1024 * 1024) {
        alert("Fichier trop lourd. Veuillez choisir un fichier de moins de 8 Mo.");
        e.target.value = '';
        return;
    }

    const reader = new FileReader();
    reader.onload = function(evt) {
        state.attachedFile = {
            name: file.name,
            type: file.type,
            data: evt.target.result // Contient "data:image/png;base64,..."
        };
        renderFilePreview();
    };
    reader.onerror = function() {
        alert("Erreur lors de la lecture du fichier.");
        e.target.value = '';
    };
    reader.readAsDataURL(file);
}

function renderFilePreview() {
    const container = document.getElementById('file-preview-area');
    if (!container) return;

    if (!state.attachedFile) {
        container.classList.add('hidden');
        container.innerHTML = '';
        return;
    }

    container.classList.remove('hidden');
    let iconName = 'file';
    
    if (state.attachedFile.type.startsWith('image/')) iconName = 'image';
    else if (state.attachedFile.type === 'application/pdf' || state.attachedFile.name.endsWith('.pdf')) iconName = 'file-text';
    else if (state.attachedFile.name.endsWith('.docx')) iconName = 'file-text';

    container.innerHTML = `
        <div class="file-preview-badge">
            <i data-lucide="${iconName}" style="width:14px;height:14px"></i>
            <span style="max-width:180px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap">${escapeHtml(state.attachedFile.name)}</span>
            <button type="button" id="btn-remove-file" title="Supprimer le fichier">
                <i data-lucide="x" style="width:12px;height:12px"></i>
            </button>
        </div>
    `;

    document.getElementById('btn-remove-file').addEventListener('click', () => {
        state.attachedFile = null;
        document.getElementById('file-upload-input').value = '';
        renderFilePreview();
    });

    lucide.createIcons();
}

// ─── UI UPDATES ────────────────────────────────────────────────────────
function addMessageUI(role, text, timestamp, webResults, isPinned) {
    const container = document.getElementById('messages-container');
    const wrapper = document.createElement('div');
    wrapper.className = 'message-wrapper ' + role;

    const formattedTime = timestamp ? formatTime(timestamp) : 'À l\'instant';
    const parsedText = formatMarkdown(text);

    const avatarHTML = role === 'assistant'
        ? '<div class="bot-avatar-icon"></div>'
        : '<div class="user-avatar-icon"><i data-lucide="user" style="width:18px;height:18px;color:white"></i></div>';

    const senderName = role === 'assistant' ? 'OmniBot' : 'Vous';

    // Construire le HTML des sources web si disponibles
    let webSourcesHTML = '';
    if (webResults && webResults.length > 0 && role === 'assistant') {
        webSourcesHTML = '<div class="web-sources">';
        webSourcesHTML += '<div class="web-sources-title">Sources Web</div>';
        webResults.forEach(r => {
            const safeTitle = escapeHtml(r.title || 'Lien');
            const safeUrl = escapeHtml(r.url || '#');
            webSourcesHTML += '<div class="web-source-link">';
            webSourcesHTML += '<span>&#x1F517;</span>';
            webSourcesHTML += '<a href="' + safeUrl + '" target="_blank" rel="noopener">' + safeTitle + '</a>';
            webSourcesHTML += '</div>';
        });
        webSourcesHTML += '</div>';
    }

    // Barre d'actions copier / épingler
    const isPinnedBool = !!isPinned;
    const actionsHTML = 
        '<div class="message-actions">' +
            '<button class="msg-action-btn copy-msg-btn"><i data-lucide="copy" style="width:12px;height:12px"></i> Copier</button>' +
            '<button class="msg-action-btn pin-msg-btn ' + (isPinnedBool ? 'pinned' : '') + '"><i data-lucide="pin" style="width:12px;height:12px"></i> ' + (isPinnedBool ? 'Désépingler' : 'Épingler') + '</button>' +
        '</div>';

    const pinnedBadgeHTML = isPinnedBool 
        ? '<div class="pinned-badge"><i data-lucide="pin" style="width:10px;height:10px"></i> Important</div>'
        : '';

    wrapper.innerHTML =
        '<div class="avatar-container">' + avatarHTML + '</div>' +
        '<div class="message-bubble">' +
            pinnedBadgeHTML +
            '<div class="message-meta">' + senderName + ' \u2022 ' + formattedTime + '</div>' +
            '<div class="message-text">' + parsedText + '</div>' +
            webSourcesHTML +
            actionsHTML +
        '</div>';

    if (isPinnedBool) {
        wrapper.classList.add('pinned-msg');
    }

    container.appendChild(wrapper);

    // Événements pour copier / épingler le message
    const bubbleEl = wrapper.querySelector('.message-bubble');
    
    bubbleEl.querySelector('.copy-msg-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        navigator.clipboard.writeText(text).then(() => {
            const btn = bubbleEl.querySelector('.copy-msg-btn');
            btn.innerHTML = '<i data-lucide="check" style="width:12px;height:12px;color:var(--color-green)"></i> Copié';
            lucide.createIcons();
            setTimeout(() => {
                btn.innerHTML = '<i data-lucide="copy" style="width:12px;height:12px"></i> Copier';
                lucide.createIcons();
            }, 2000);
        });
    });

    bubbleEl.querySelector('.pin-msg-btn').addEventListener('click', (e) => {
        e.stopPropagation();
        togglePinMessage(state.currentChatId, timestamp || '', wrapper, text);
    });

    container.scrollTop = container.scrollHeight;
    lucide.createIcons();
}

function showTypingIndicator(show) {
    const indicator = document.getElementById('typing-indicator');
    const container = document.getElementById('messages-container');

    if (show) {
        indicator.classList.remove('hidden');
        container.scrollTop = container.scrollHeight;
    } else {
        indicator.classList.add('hidden');
    }
}

function updateProviderUI() {
    const label = document.getElementById('active-provider-label');
    const dot = document.querySelector('.provider-status-badge .status-dot');

    label.textContent = capitalize(state.provider);

    // Vérifier si nous avons une clé pour ce provider côté serveur
    const hasServer = !!state.envKeysStatus[state.provider];

    if (hasServer) {
        dot.className = 'status-dot green';
        dot.title = 'Clé serveur active';
    } else {
        dot.className = 'status-dot red';
        dot.title = 'Clé manquante — configurez-la via ⚙️ Configuration API';
    }
}

function updateLoginUI() {
    const loginBtn = document.getElementById('btn-login-header');
    const profileWidget = document.getElementById('user-profile-widget');

    if (state.isLoggedIn && state.user) {
        loginBtn.classList.add('hidden');
        profileWidget.classList.remove('hidden');
        
        let displayName = state.user.name || 'Utilisateur';
        document.getElementById('user-display-name').textContent = displayName;
    } else {
        loginBtn.classList.remove('hidden');
        profileWidget.classList.add('hidden');
    }
}

function fillSettingsInputs() {
    document.getElementById('api-key-claude').value = state.apiKeys.claude;
    document.getElementById('api-key-gemini').value = state.apiKeys.gemini;
    document.getElementById('api-key-groq').value = state.apiKeys.groq;
    
    // Config auth Firebase/Supabase
    document.getElementById('config-firebase-apikey').value = state.authConfig.firebaseApiKey || '';
    document.getElementById('config-firebase-authdomain').value = state.authConfig.firebaseAuthDomain || '';
    document.getElementById('config-supabase-url').value = state.authConfig.supabaseUrl || '';
    document.getElementById('config-supabase-key').value = state.authConfig.supabaseKey || '';

    // Cacher le message de feedback
    const feedback = document.getElementById('save-keys-feedback');
    if (feedback) feedback.classList.add('hidden');
}

function updateSettingsStatusUI() {
    const claudeStatus = document.getElementById('status-env-claude');
    const geminiStatus = document.getElementById('status-env-gemini');
    const groqStatus = document.getElementById('status-env-groq');

    updateKeyBadge(claudeStatus, state.envKeysStatus.claude);
    updateKeyBadge(geminiStatus, state.envKeysStatus.gemini);
    updateKeyBadge(groqStatus, state.envKeysStatus.groq);
}

function updateKeyBadge(element, isConfigured) {
    if (element) {
        if (isConfigured) {
            element.textContent = 'Prête ✓';
            element.className = 'env-status-label loaded';
        } else {
            element.textContent = 'Non configurée';
            element.className = 'env-status-label missing';
        }
    }
}

function getSortedChatIds() {
    return Object.keys(state.chats).sort((a, b) => {
        const chatA = state.chats[a];
        const chatB = state.chats[b];
        
        const pinA = chatA.is_pinned ? 1 : 0;
        const pinB = chatB.is_pinned ? 1 : 0;
        if (pinA !== pinB) return pinB - pinA;

        const timeA = parseInt(a.split('_')[1]) || 0;
        const timeB = parseInt(b.split('_')[1]) || 0;
        return timeB - timeA;
    });
}

function renderHistoryList() {
    const historyList = document.getElementById('chats-history-list');
    historyList.innerHTML = '';

    const chatIds = getSortedChatIds();

    if (chatIds.length === 0) {
        historyList.innerHTML = '<div class="empty-history-text">Aucun chat historique</div>';
        return;
    }

    chatIds.forEach(id => {
        const chat = state.chats[id];
        const item = document.createElement('div');
        item.className = 'history-item' + (id === state.currentChatId ? ' active' : '') + (chat.is_pinned ? ' pinned-conv' : '');
        item.addEventListener('click', () => selectChat(id));

        const titleSpan = document.createElement('span');
        titleSpan.textContent = chat.title;
        item.appendChild(titleSpan);

        // Conteneur d'actions sur l'historique
        const actionsContainer = document.createElement('div');
        actionsContainer.className = 'history-item-actions';

        // Bouton Épingler
        const pinBtn = document.createElement('button');
        pinBtn.className = 'pin-btn' + (chat.is_pinned ? ' pinned' : '');
        pinBtn.title = chat.is_pinned ? 'Désépingler' : 'Épingler';
        pinBtn.innerHTML = `<i data-lucide="${chat.is_pinned ? 'pin-off' : 'pin'}" style="width:13px;height:13px"></i>`;
        pinBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            togglePinChat(id);
        });
        actionsContainer.appendChild(pinBtn);

        // Bouton Copier la discussion complète
        const copyBtn = document.createElement('button');
        copyBtn.title = 'Copier la conversation (Markdown)';
        copyBtn.innerHTML = '<i data-lucide="copy" style="width:13px;height:13px"></i>';
        copyBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            copyChatTranscript(id, copyBtn);
        });
        actionsContainer.appendChild(copyBtn);

        // Bouton Supprimer
        const deleteBtn = document.createElement('button');
        deleteBtn.className = 'delete-btn';
        deleteBtn.title = 'Supprimer';
        deleteBtn.innerHTML = '<i data-lucide="trash-2" style="width:13px;height:13px"></i>';
        deleteBtn.addEventListener('click', (e) => deleteChat(id, e));
        actionsContainer.appendChild(deleteBtn);

        item.appendChild(actionsContainer);
        historyList.appendChild(item);
    });
    lucide.createIcons();
}

function showSaveFeedback(message, type) {
    const feedback = document.getElementById('save-keys-feedback');
    if (!feedback) return;
    feedback.textContent = message;
    feedback.className = 'save-feedback ' + (type === 'success' ? 'feedback-success' : 'feedback-info');
    feedback.classList.remove('hidden');
    setTimeout(() => feedback.classList.add('hidden'), 4000);
}

// ─── AUTHENTIFICATION : EMAIL, GOOGLE, OTP ─────────────────────────────

async function handleSupabaseSignUp(email, password) {
    if (supabaseClientInstance) {
        try {
            const { data, error } = await supabaseClientInstance.auth.signUp({ email, password });
            if (error) throw error;
            alert("Inscription Supabase réussie ! Vous pouvez maintenant vous connecter.");
        } catch (err) {
            alert("Échec de l'inscription : " + err.message);
        }
    } else {
        // Simulation locale
        let users = JSON.parse(localStorage.getItem('mock_supabase_users') || '{}');
        if (users[email]) {
            alert("Cet email est déjà enregistré (Simulation). Connectez-vous ou utilisez un autre e-mail.");
            return;
        }
        users[email] = password;
        localStorage.setItem('mock_supabase_users', JSON.stringify(users));
        alert("Inscription simulée réussie !");
    }
}

async function handleSupabaseSignIn(email, password) {
    if (supabaseClientInstance) {
        try {
            const { data, error } = await supabaseClientInstance.auth.signInWithPassword({ email, password });
            if (error) throw error;
            
            state.isLoggedIn = true;
            state.user = {
                email: data.user.email,
                name: data.user.email.split('@')[0],
                provider: 'supabase'
            };
            localStorage.setItem('omnibot_user_session', JSON.stringify(state.user));
            document.getElementById('login-modal').classList.add('hidden');
            updateLoginUI();
        } catch (err) {
            alert("Erreur d'authentification : " + err.message);
        }
    } else {
        // Simulation locale
        let users = JSON.parse(localStorage.getItem('mock_supabase_users') || '{}');
        if (email === 'test@test.com' || (users[email] && users[email] === password)) {
            state.isLoggedIn = true;
            state.user = {
                email: email,
                name: email.split('@')[0].toUpperCase(),
                provider: 'supabase'
            };
            localStorage.setItem('omnibot_user_session', JSON.stringify(state.user));
            document.getElementById('login-modal').classList.add('hidden');
            updateLoginUI();
        } else {
            alert("Combinaison email/mot de passe incorrecte. Utilisez 'test@test.com' (tous mots de passe valides) ou inscrivez-vous.");
        }
    }
}

async function handleGoogleLogin() {
    if (firebaseAuthInstance) {
        try {
            const provider = new firebase.auth.GoogleAuthProvider();
            const result = await firebaseAuthInstance.signInWithPopup(provider);
            const user = result.user;
            
            state.isLoggedIn = true;
            state.user = {
                email: user.email,
                name: user.displayName || user.email.split('@')[0],
                provider: 'firebase'
            };
            localStorage.setItem('omnibot_user_session', JSON.stringify(state.user));
            document.getElementById('login-modal').classList.add('hidden');
            updateLoginUI();
        } catch (err) {
            alert("Erreur d'authentification Google : " + err.message);
        }
    } else {
        // Simulation
        state.isLoggedIn = true;
        state.user = {
            email: 'google-user@gmail.com',
            name: 'Utilisateur Google',
            provider: 'firebase'
        };
        localStorage.setItem('omnibot_user_session', JSON.stringify(state.user));
        document.getElementById('login-modal').classList.add('hidden');
        updateLoginUI();
    }
}

function resetOtpForm() {
    clearInterval(otpTimerInterval);
    document.getElementById('otp-step-phone').classList.remove('hidden');
    document.getElementById('otp-step-code').classList.add('hidden');
    document.getElementById('otp-phone').value = '';
    document.getElementById('otp-code').value = '';
}

function startOtpTimer(expiresInSeconds) {
    let remaining = expiresInSeconds;
    const label = document.getElementById('otp-timer-label');
    
    clearInterval(otpTimerInterval);
    otpTimerInterval = setInterval(() => {
        remaining--;
        if (remaining <= 0) {
            clearInterval(otpTimerInterval);
            label.textContent = "Code OTP expiré. Redemandez un code.";
        } else {
            const m = Math.floor(remaining / 60);
            const s = remaining % 60;
            label.textContent = `Expire dans ${m}:${s < 10 ? '0' : ''}${s}`;
        }
    }, 1000);
}

async function requestOTP(phone) {
    const requestBtn = document.getElementById('btn-otp-request');
    requestBtn.disabled = true;
    requestBtn.textContent = 'Envoi...';

    try {
        const res = await fetch('http://localhost:3000/auth/otp/request', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phoneNumber: phone })
        });
        
        if (!res.ok) {
            const errData = await res.json();
            throw new Error(errData.message || 'Erreur lors de la demande OTP.');
        }

        const data = await res.json();
        otpPhoneNumber = phone;
        
        document.getElementById('otp-step-phone').classList.add('hidden');
        document.getElementById('otp-step-code').classList.remove('hidden');
        
        startOtpTimer(data.expiresIn || 600);
        alert(data.message || 'Code OTP envoyé !');
    } catch (err) {
        console.warn("[OTP] Problème d'envoi OTP réel, bascule en simulation :", err);
        // Simulation si NestJS indisponible
        otpPhoneNumber = phone;
        document.getElementById('otp-step-phone').classList.add('hidden');
        document.getElementById('otp-step-code').classList.remove('hidden');
        startOtpTimer(600);
        alert("[OTP - SIMULATION] Impossible de joindre le serveur NestJS (port 3000).\nMode simulation activé : Entrez '123456' pour valider.");
    } finally {
        requestBtn.disabled = false;
        requestBtn.textContent = 'Demander le code OTP';
    }
}

async function verifyOTP(code) {
    const verifyBtn = document.getElementById('btn-otp-verify');
    verifyBtn.disabled = true;
    verifyBtn.textContent = 'Vérification...';

    try {
        const res = await fetch('http://localhost:3000/auth/otp/verify', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ phoneNumber: otpPhoneNumber, otpCode: code })
        });

        if (!res.ok) {
            const errData = await res.json();
            throw new Error(errData.message || 'OTP invalide');
        }

        const data = await res.json();
        
        state.isLoggedIn = true;
        state.user = {
            phone: data.user.phoneNumber,
            name: data.user.name || data.user.phoneNumber,
            provider: 'nestjs_otp',
            token: data.accessToken
        };
        
        localStorage.setItem('omnibot_user_session', JSON.stringify(state.user));
        document.getElementById('login-modal').classList.add('hidden');
        updateLoginUI();
        clearInterval(otpTimerInterval);
    } catch (err) {
        console.warn("[OTP] Vérification réelle échouée ou serveur indisponible, test simulation :", err);
        if (code === '123456') {
            state.isLoggedIn = true;
            state.user = {
                phone: otpPhoneNumber,
                name: "Utilisateur OTP " + otpPhoneNumber,
                provider: 'nestjs_otp'
            };
            localStorage.setItem('omnibot_user_session', JSON.stringify(state.user));
            document.getElementById('login-modal').classList.add('hidden');
            updateLoginUI();
            clearInterval(otpTimerInterval);
        } else {
            alert("Code incorrect.");
        }
    } finally {
        verifyBtn.disabled = false;
        verifyBtn.textContent = 'Vérifier et se connecter';
    }
}

// ─── API KEY MANAGEMENT ────────────────────────────────────────────────
async function saveKeysToServer() {
    const claude = document.getElementById('api-key-claude').value.trim();
    const gemini = document.getElementById('api-key-gemini').value.trim();
    const groq = document.getElementById('api-key-groq').value.trim();

    // Récupérer les configs auth de settings
    const fbKey = document.getElementById('config-firebase-apikey').value.trim();
    const fbDomain = document.getElementById('config-firebase-authdomain').value.trim();
    const sbUrl = document.getElementById('config-supabase-url').value.trim();
    const sbKey = document.getElementById('config-supabase-key').value.trim();

    state.authConfig = {
        firebaseApiKey: fbKey,
        firebaseAuthDomain: fbDomain,
        supabaseUrl: sbUrl,
        supabaseKey: sbKey
    };
    saveAuthConfig();
    initRealAuthSDKs();

    if (!claude && !gemini && !groq && !fbKey && !sbUrl) {
        showSaveFeedback('Configurations mises à jour.', 'info');
        return;
    }

    const saveBtn = document.getElementById('btn-save-keys');
    saveBtn.disabled = true;
    saveBtn.textContent = 'Enregistrement...';

    try {
        const res = await fetch('/api/keys/save', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ claude, gemini, groq })
        });

        if (!res.ok) throw new Error('Erreur serveur');

        const data = await res.json();

        // Mettre à jour le statut local
        state.envKeysStatus.claude = data.claude;
        state.envKeysStatus.gemini = data.gemini;
        state.envKeysStatus.groq = data.groq;

        // Vider les champs des LLM
        state.apiKeys = { claude: '', gemini: '', groq: '' };
        document.getElementById('api-key-claude').value = '';
        document.getElementById('api-key-gemini').value = '';
        document.getElementById('api-key-groq').value = '';

        updateProviderUI();
        updateSettingsStatusUI();

        showSaveFeedback('✓ Paramètres enregistrés avec succès !', 'success');

    } catch (err) {
        console.error(err);
        showSaveFeedback('Erreur lors de la sauvegarde. Vérifiez la connexion au serveur.', 'info');
    } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Enregistrer les clés';
    }
}

// ─── HELPERS ───────────────────────────────────────────────────────────
function escapeHtml(text) {
    if (!text) return '';
    return text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');
}

function formatMarkdown(text) {
    if (!text) return '';

    let html = text;

    // Échapper le HTML brut pour des raisons de sécurité
    html = html
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');

    // 1. Blocs de code ```
    html = html.replace(/```([\s\S]*?)```/g, function(match, code) {
        return '<pre><code>' + code.trim() + '</code></pre>';
    });

    // 2. Code en ligne `code`
    html = html.replace(/`([^`]+)`/g, '<code>$1</code>');

    // 3. Gras **texte**
    html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');

    // 4. Italique *texte*
    html = html.replace(/\*([^*]+)\*/g, '<em>$1</em>');

    // 5. Retours à la ligne
    html = html.replace(/\n/g, '<br>');

    return html;
}

function formatTime(isoString) {
    try {
        const d = new Date(isoString);
        if (isNaN(d.getTime())) return 'À l\'instant';
        return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
        return 'À l\'instant';
    }
}

function capitalize(s) {
    if (!s) return '';
    return s.charAt(0).toUpperCase() + s.slice(1);
}

// ─── PERSISTENCE & SERVICES ───────────────────────────────────────────
function loadLocalHistory() {
    const saved = localStorage.getItem('omnibot_history');
    if (saved) {
        try {
            state.chats = JSON.parse(saved);
        } catch (e) {
            console.error('Erreur lors de la lecture de l\'historique depuis localStorage', e);
            state.chats = {};
        }
    }
}

function saveHistoryToLocal() {
    localStorage.setItem('omnibot_history', JSON.stringify(state.chats));
}

async function checkServerKeysStatus() {
    try {
        const res = await fetch('/api/keys/status');
        if (res.ok) {
            const data = await res.json();
            state.envKeysStatus = data;
        }
    } catch (e) {
        console.error('Impossible de contacter le statut des cles serveur.', e);
    } finally {
        updateProviderUI();
        updateSettingsStatusUI();
    }
}

// ─── MEMORY & SYNC ─────────────────────────────────────────────────────

async function syncHistoryToServer() {
    try {
        if (Object.keys(state.chats).length === 0) return;

        const syncChats = {};
        for (let cid in state.chats) {
            syncChats[cid] = {
                title: state.chats[cid].title,
                messages: state.chats[cid].messages || [],
                is_pinned: state.chats[cid].is_pinned ? 1 : 0
            };
        }

        const res = await fetch('/api/conversations/sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                chats: syncChats,
                provider: state.provider
            })
        });

        if (res.ok) {
            const data = await res.json();
            if (data.stats) {
                state.memoryStats = data.stats;
                updateMemoryWidget();
            }
            console.log('[Sync] ' + data.synced_messages + ' messages synchronises.');
        }
    } catch (e) {
        console.error('[Sync] Erreur:', e);
    }
}

async function loadMemoryStats() {
    try {
        const res = await fetch('/api/memory/stats');
        if (res.ok) {
            state.memoryStats = await res.json();
            updateMemoryWidget();
        }
    } catch (e) {
        console.error('[Memory] Erreur stats:', e);
    }
}

function updateMemoryWidget() {
    const stats = state.memoryStats;
    const convEl = document.getElementById('stat-conversations');
    const msgEl = document.getElementById('stat-messages');
    const sizeEl = document.getElementById('stat-db-size');
    const statusEl = document.getElementById('memory-status-text');

    if (convEl) convEl.textContent = stats.total_conversations || 0;
    if (msgEl) msgEl.textContent = stats.total_messages || 0;
    if (sizeEl) sizeEl.textContent = stats.db_size || '0 B';

    if (statusEl) {
        if (stats.total_messages > 0) {
            statusEl.textContent = 'Active - ' + stats.total_messages + ' souvenirs';
        } else {
            statusEl.textContent = 'Active - En attente';
        }
    }
}

function showContextBadges(memoryUsed, webUsed) {
    const container = document.getElementById('context-badges');
    if (!container) return;
    container.innerHTML = '';

    if (memoryUsed) {
        const badge = document.createElement('span');
        badge.className = 'context-badge memory';
        badge.innerHTML = '<i data-lucide="brain"></i> Memoire';
        container.appendChild(badge);
    }

    if (webUsed) {
        const badge = document.createElement('span');
        badge.className = 'context-badge web';
        badge.innerHTML = '<i data-lucide="globe"></i> Web';
        container.appendChild(badge);
    }

    lucide.createIcons();

    // Auto-effacer apres 8 secondes
    if (memoryUsed || webUsed) {
        setTimeout(() => {
            container.innerHTML = '';
        }, 8000);
    }
}
