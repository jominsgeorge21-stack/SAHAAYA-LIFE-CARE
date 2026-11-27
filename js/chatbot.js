/* ==========================================================================
   SAHAAYA — Interactive "How to Book" Chatbot Assistant
   Script: js/chatbot.js
   Provides step-by-step booking guidance, live assistant count lookups,
   privacy/status explanations, and quick-action navigation without fake data.
   ========================================================================== */

(() => {
  "use strict";

  const SERVICE_CATEGORIES = [
    "Daily Errands & Shopping",
    "Elder & Companion Care",
    "Appointment & Travel Escort",
    "Scheduling & Admin Support",
    "Home Organization & Setup",
    "Event & Hospitality Help"
  ];

  const DEFAULT_CHIPS = [
    { label: "How to Book", query: "How do I book a personal assistant?" },
    { label: "6 Services", query: "What services can I book?" },
    { label: "Available Assistants", query: "Are assistants available right now?" },
    { label: "Phone & Privacy", query: "When do I see the assistant phone number?" },
    { label: "Cancel Booking", query: "Can I cancel or edit a booking?" }
  ];

  const GUIDED_STEPS = [
    {
      title: "Step 1 of 4 — Sign In as a Customer",
      body: "Create a Customer account (Full Name, Email, Phone, Password, Location) or log in via the Customer tab. Admin accounts cannot be created via public sign-up.",
      actions: [
        { label: "Create Customer Account", href: "register.html?role=customer", style: "primary" },
        { label: "Sign In", href: "login.html?role=customer", style: "outline" }
      ],
      nextChip: { label: "Next: Step 2 →", query: "__guide_step_2" }
    },
    {
      title: "Step 2 of 4 — Pick Service, Assistant & Future Schedule",
      body: "Open the Booking Form or Customer Dashboard. Select one of the 6 service categories, choose a Personal Assistant (or 'Open Request'), pick a valid future Date and Time, enter your service Location, and write at least 5 characters under Requirements.",
      actions: [{ label: "Open Booking Form", href: "booking.html", style: "primary" }],
      nextChip: { label: "Next: Step 3 →", query: "__guide_step_3" }
    },
    {
      title: "Step 3 of 4 — Submit & Get Your Unique Booking ID",
      body: "Submitting saves your request to SQLite, generates a unique Booking ID (SAH-YYYYMMDD-XXXX) with status Pending, and sends a real-time notification to the assistant.",
      actions: [
        { label: "Track in Customer Dashboard", href: "customer-dashboard.html", style: "outline" }
      ],
      nextChip: { label: "Next: Step 4 →", query: "__guide_step_4" }
    },
    {
      title: "Step 4 of 4 — Acceptance & Direct Contact",
      body: "Assistant phone numbers stay private while Pending. Once the assistant accepts, your Booking Confirmed card unlocks their phone number plus dynamic Contact on WhatsApp, Send SMS, and Call Assistant buttons.",
      actions: [{ label: "Start Booking Now", href: "booking.html", style: "primary" }],
      nextChip: { label: "Ask Another Question", query: "What can you help me with?" }
    }
  ];

  function escapeHtml(text) {
    const div = document.createElement("div");
    div.textContent = text == null ? "" : String(text);
    return div.innerHTML;
  }

  function getSessionContext() {
    if (window.SahaayaAPI && typeof window.SahaayaAPI.getSession === "function") {
      return window.SahaayaAPI.getSession();
    }
    return null;
  }

  function getCurrentPageName() {
    const parts = (window.location.pathname || "").split("/").filter(Boolean);
    return parts.length > 0 ? parts[parts.length - 1].toLowerCase() : "index.html";
  }

  function buildWelcomeReply() {
    const session = getSessionContext();
    const page = getCurrentPageName();
    let intro =
      "Hello! I'm your SAHAAYA Booking Guide. Ask me how to book a personal assistant, pick a service, check live assistant availability, or unlock assistant contact details.";

    if (session && session.role === "customer") {
      intro = `Welcome back, ${session.fullName || "Customer"}! You're signed in as a Customer. Ask me any question or jump straight into booking an assistant.`;
    } else if (session && session.role) {
      intro = `Hi ${session.fullName || ""}! You're currently signed in as "${session.role}". Note that submitting new customer bookings requires a Customer account.`;
    } else if (page === "booking.html") {
      intro =
        "You're on the SAHAAYA Booking page! Note that you'll need to sign in as a Customer to submit a booking. Ask me about required fields, past-date rules, or Open Requests.";
    }

    return {
      text: intro,
      steps: [
        "1. Sign in or register as a Customer.",
        "2. Pick Service, Assistant (or Open Request), Future Date/Time, Location & Requirements.",
        "3. Submit to receive your SAH-... Booking ID, then unlock WhatsApp/SMS/Call once Accepted."
      ],
      actions:
        session && session.role === "customer"
          ? [
              { label: "Open Booking Form", href: "booking.html", style: "primary" },
              { label: "Customer Dashboard", href: "customer-dashboard.html", style: "outline" }
            ]
          : [
              { label: "Book an Assistant", href: "booking.html", style: "primary" },
              { label: "Customer Sign Up", href: "register.html?role=customer", style: "outline" }
            ],
      chips: [
        { label: "Walk Me Step-by-Step", query: "__guide_step_1" },
        ...DEFAULT_CHIPS.slice(1)
      ]
    };
  }

  function formatGuidedStep(stepIndex) {
    const step = GUIDED_STEPS[stepIndex] || GUIDED_STEPS[0];
    return {
      title: step.title,
      text: step.body,
      actions: step.actions,
      chips: [step.nextChip, DEFAULT_CHIPS[0], DEFAULT_CHIPS[3]]
    };
  }

  async function resolveLiveAssistantsReply() {
    try {
      const assistants = window.SahaayaAPI
        ? await window.SahaayaAPI.request("/api/assistants/", { skipAuth: true })
        : [];
      const list = Array.isArray(assistants) ? assistants : [];

      if (list.length === 0) {
        return {
          title: "Live Assistant Directory: 0 Listed Right Now",
          text: "No registered Personal Assistants are currently active in the public directory (SAHAAYA starts with zero fake users). You can still submit a booking using 'Open Request' so any newly registered/approved assistant can accept it.",
          actions: [
            { label: "Submit Open Request", href: "booking.html", style: "primary" },
            { label: "Become an Assistant", href: "register.html?role=assistant", style: "outline" }
          ],
          chips: [
            { label: "How to Book", query: "How do I book a personal assistant?" },
            { label: "Phone & Privacy", query: "When do I see the assistant phone number?" }
          ]
        };
      }

      const preview = list
        .slice(0, 4)
        .map(
          (a) =>
            `${a.full_name} (${a.location || "Available"}) — ${(a.services || [])
              .slice(0, 2)
              .join(", ")}`
        );

      return {
        title: `Live Directory: ${list.length} Assistant(s) Available`,
        text: "Phone numbers stay private until your booking is Accepted. Here are assistants ready for requests:",
        steps: preview,
        actions: [
          { label: "Book an Assistant", href: "booking.html", style: "primary" },
          { label: "Browse Directory", href: "customer-dashboard.html", style: "outline" }
        ],
        chips: [DEFAULT_CHIPS[0], DEFAULT_CHIPS[3]]
      };
    } catch {
      return {
        title: "Assistant Availability Lookup",
        text: "Ensure the Django server is running to inspect live registered assistants. Open the Booking Form or Customer Dashboard to browse and filter assistants.",
        actions: [{ label: "Open Booking Form", href: "booking.html", style: "primary" }],
        chips: DEFAULT_CHIPS
      };
    }
  }

  async function resolveBotResponse(rawInput) {
    const query = (rawInput || "").trim();
    const lower = query.toLowerCase();

    if (lower === "__guide_step_1") return formatGuidedStep(0);
    if (lower === "__guide_step_2") return formatGuidedStep(1);
    if (lower === "__guide_step_3") return formatGuidedStep(2);
    if (lower === "__guide_step_4") return formatGuidedStep(3);

    if (
      /available|assistants?\s*(list|now|free|count|directory|how many)|find\s+assistant|who\s+is/.test(
        lower
      )
    ) {
      return resolveLiveAssistantsReply();
    }

    if (
      /phone|number|whatsapp|sms|call|contact|privacy|hidden|unlock|expose/.test(lower)
    ) {
      return {
        title: "Contact & Phone Privacy Rule",
        text: "Assistant phone numbers are never shown during search or while a booking is Pending. Once a Personal Assistant accepts your booking:",
        steps: [
          "Booking status changes to Accepted and you receive a notification.",
          "Your Booking Confirmed card displays the Assistant Name & Phone Number.",
          "Three dynamic buttons unlock: Contact on WhatsApp (wa.me), Send SMS (sms:), and Call Assistant (tel:)."
        ],
        actions: [
          { label: "View Bookings / Confirmations", href: "customer-dashboard.html", style: "primary" },
          { label: "Track on Booking Page", href: "booking.html", style: "outline" }
        ],
        chips: [
          { label: "How to Book", query: "How do I book a personal assistant?" },
          { label: "Booking Statuses", query: "Explain all booking statuses" }
        ]
      };
    }

    if (/service|category|categories|offer|help with|errands|elder|escort|event|home/.test(lower)) {
      return {
        title: "6 SAHAAYA Service Categories",
        text: "You can request personal assistance across these verified categories:",
        steps: SERVICE_CATEGORIES,
        actions: [
          { label: "Book Errands & Shopping", href: "booking.html?service=Daily%20Errands%20%26%20Shopping", style: "outline" },
          { label: "Book Elder Care", href: "booking.html?service=Elder%20%26%20Companion%20Care", style: "outline" },
          { label: "Open Booking Form", href: "booking.html", style: "primary" }
        ],
        chips: [DEFAULT_CHIPS[0], DEFAULT_CHIPS[2]]
      };
    }

    if (/cancel|past|date|time|today|validation|requirement|invalid|edit/.test(lower)) {
      return {
        title: "Booking Rules & Cancellation Policy",
        text: "Here are the validation and cancellation rules enforced by SAHAAYA:",
        steps: [
          "Past Dates Blocked: You can only book today's upcoming times or future dates.",
          "Requirements Minimum: Enter at least 5 characters describing what you need.",
          "Open Request Option: Leave assistant selection as 'Open Request' if you want the next available assistant to respond.",
          "Cancelling: You can cancel a booking while its status is Pending (before acceptance) from My Bookings or the Booking Tracker."
        ],
        actions: [
          { label: "Open My Bookings", href: "customer-dashboard.html", style: "primary" },
          { label: "Open Booking Form", href: "booking.html", style: "outline" }
        ],
        chips: [
          { label: "Booking Statuses", query: "Explain all booking statuses" },
          DEFAULT_CHIPS[0]
        ]
      };
    }

    if (/status|pending|accept|reject|complete|track|booking id|sah-/.test(lower)) {
      return {
        title: "Booking ID & 5 Status Lifecycle",
        text: "Every submitted booking gets a unique ID (SAH-YYYYMMDD-XXXX) and moves through these statuses:",
        steps: [
          "Pending — Saved in SQLite and awaiting assistant review (phone hidden).",
          "Accepted — Assistant accepted; Booking Confirmed + WhatsApp/SMS/Call unlocked.",
          "Completed — Task finished and archived in Booking History & Reports.",
          "Rejected — Assistant declined the pending request.",
          "Cancelled — You cancelled an eligible Pending booking."
        ],
        actions: [
          { label: "Track Booking Status", href: "booking.html", style: "outline" },
          { label: "Customer Dashboard", href: "customer-dashboard.html", style: "primary" }
        ],
        chips: [DEFAULT_CHIPS[3], DEFAULT_CHIPS[4]]
      };
    }

    if (/register|sign up|signup|login|sign in|account|role|admin/.test(lower)) {
      return {
        title: "Account Registration & Role Access",
        text: "Bookings are submitted using a Customer account:",
        steps: [
          "Customer Sign-Up: Full Name, Email, Phone, Password (min 8 chars + letter & number), and Location.",
          "Personal Assistant Sign-Up: Includes Services Offered, Experience, and Weekly Availability.",
          "Admin Security: Public registration for Admin accounts is strictly blocked."
        ],
        actions: [
          { label: "Register Customer", href: "register.html?role=customer", style: "primary" },
          { label: "Sign In", href: "login.html", style: "outline" }
        ],
        chips: [
          { label: "Walk Me Step-by-Step", query: "__guide_step_1" },
          DEFAULT_CHIPS[1]
        ]
      };
    }

    if (/report|pdf|csv|export|print/.test(lower)) {
      return {
        title: "Reports, CSV & PDF Downloads",
        text: "Once signed in, open the Reports section in your dashboard or visit the Reports Center to:",
        steps: [
          "View booking counts and distribution across service categories.",
          "Download a formatted Navy & Sky Blue PDF report generated by the Django ReportLab backend.",
          "Export CSV tables or print a clean view."
        ],
        actions: [{ label: "Open Reports Center", href: "reports.html", style: "primary" }],
        chips: [DEFAULT_CHIPS[0], DEFAULT_CHIPS[3]]
      };
    }

    if (/step by step|walkthrough|guide me|next step/.test(lower)) {
      return formatGuidedStep(0);
    }

    if (/book|how|start|create|schedule|need|help|hi|hello|hey|sahaaya/.test(lower)) {
      const session = getSessionContext();
      return {
        title: "How to Book a Personal Assistant on SAHAAYA",
        text: "Follow these quick steps to book an assistant safely:",
        steps: [
          "1. Sign up or log in with a Customer account.",
          "2. Open 'Book an Assistant' (booking.html or Dashboard sidebar -> Book Assistant).",
          "3. Choose your Service Category, Assistant (or Open Request), Future Date & Time, Location, and Requirements.",
          "4. Submit to get your unique SAH-... Booking ID in Pending status.",
          "5. Once the assistant accepts, open Booking Confirmed to unlock their phone and WhatsApp/SMS/Call links."
        ],
        actions:
          session && session.role === "customer"
            ? [
                { label: "Book Assistant Now", href: "booking.html", style: "primary" },
                { label: "Customer Dashboard", href: "customer-dashboard.html", style: "outline" }
              ]
            : [
                { label: "Register Customer", href: "register.html?role=customer", style: "primary" },
                { label: "Open Booking Form", href: "booking.html", style: "outline" }
              ],
        chips: [
          { label: "Walk Me Step-by-Step", query: "__guide_step_1" },
          DEFAULT_CHIPS[1],
          DEFAULT_CHIPS[2],
          DEFAULT_CHIPS[3]
        ]
      };
    }

    return {
      title: "Booking Guide Topics",
      text: "I'm focused on helping you book on SAHAAYA! Try choosing one of these quick topics or ask about services, dates, privacy, or cancellation:",
      actions: [{ label: "Open Booking Form", href: "booking.html", style: "primary" }],
      chips: [{ label: "Walk Me Step-by-Step", query: "__guide_step_1" }, ...DEFAULT_CHIPS]
    };
  }

  function initBookingChatbot() {
    if (document.getElementById("sahaayaChatbotRoot")) return;

    const root = document.createElement("div");
    root.className = "sahaaya-chatbot-root";
    root.id = "sahaayaChatbotRoot";

    root.innerHTML = `
      <div
        class="chatbot-window"
        id="sahaayaChatbotWindow"
        role="dialog"
        aria-modal="false"
        aria-labelledby="chatbotHeaderTitle"
        aria-hidden="true"
      >
        <div class="chatbot-header">
          <div class="chatbot-header-info">
            <div class="chatbot-avatar" aria-hidden="true">
              <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
              </svg>
            </div>
            <div>
              <h2 class="chatbot-title" id="chatbotHeaderTitle">SAHAAYA Booking Guide</h2>
              <p class="chatbot-subtitle">Step-by-step booking help &bull; Online</p>
            </div>
          </div>
          <div class="chatbot-header-actions">
            <button
              type="button"
              class="chatbot-icon-btn"
              id="chatbotResetBtn"
              title="Restart conversation"
              aria-label="Restart booking chat"
            >
              <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="1 4 1 10 7 10"></polyline>
                <path d="M3.51 15a9 9 0 1 0 2.13-9.36L1 10"></path>
              </svg>
            </button>
            <button
              type="button"
              class="chatbot-icon-btn"
              id="chatbotCloseBtn"
              title="Close guide"
              aria-label="Close booking guide"
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round">
                <line x1="18" y1="6" x2="6" y2="18"></line>
                <line x1="6" y1="6" x2="18" y2="18"></line>
              </svg>
            </button>
          </div>
        </div>

        <div class="chatbot-messages" id="chatbotMessages" aria-live="polite"></div>

        <form class="chatbot-input-bar" id="chatbotForm" autocomplete="off">
          <input
            type="text"
            id="chatbotInput"
            class="chatbot-input"
            placeholder="Ask how to book, services, privacy..."
            aria-label="Ask how to book on SAHAAYA"
            maxlength="240"
          />
          <button
            type="submit"
            class="chatbot-send-btn"
            aria-label="Send message"
          >
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <line x1="22" y1="2" x2="11" y2="13"></line>
              <polygon points="22 2 15 22 11 13 2 9 22 2"></polygon>
            </svg>
          </button>
        </form>
      </div>

      <button
        type="button"
        class="chatbot-fab"
        id="sahaayaChatbotToggle"
        aria-expanded="false"
        aria-controls="sahaayaChatbotWindow"
      >
        <span class="chatbot-fab-icon" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round">
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"></path>
          </svg>
        </span>
        <span class="chatbot-fab-label">How to Book?</span>
      </button>
    `;

    document.body.appendChild(root);

    const toggleBtn = document.getElementById("sahaayaChatbotToggle");
    const chatWindow = document.getElementById("sahaayaChatbotWindow");
    const closeBtn = document.getElementById("chatbotCloseBtn");
    const resetBtn = document.getElementById("chatbotResetBtn");
    const messagesEl = document.getElementById("chatbotMessages");
    const chatForm = document.getElementById("chatbotForm");
    const chatInput = document.getElementById("chatbotInput");

    let isOpen = false;
    let isBusy = false;

    function scrollToBottom() {
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }

    function appendUserMessage(text) {
      const bubble = document.createElement("div");
      bubble.className = "chatbot-msg chatbot-msg-user";
      bubble.innerHTML = `<div class="chatbot-bubble">${escapeHtml(text)}</div>`;
      messagesEl.appendChild(bubble);
      scrollToBottom();
    }

    function appendBotMessage(reply) {
      const wrap = document.createElement("div");
      wrap.className = "chatbot-msg chatbot-msg-bot";

      const titleHtml = reply.title
        ? `<div class="chatbot-msg-title">${escapeHtml(reply.title)}</div>`
        : "";
      const textHtml = reply.text
        ? `<p class="chatbot-msg-text">${escapeHtml(reply.text)}</p>`
        : "";
      const stepsHtml =
        Array.isArray(reply.steps) && reply.steps.length > 0
          ? `<ul class="chatbot-step-list">${reply.steps
              .map((s) => `<li>${escapeHtml(s)}</li>`)
              .join("")}</ul>`
          : "";
      const actionsHtml =
        Array.isArray(reply.actions) && reply.actions.length > 0
          ? `<div class="chatbot-action-row">${reply.actions
              .map(
                (a) =>
                  `<a href="${escapeHtml(a.href)}" class="chatbot-action-link ${
                    a.style === "primary" ? "is-primary" : ""
                  }">${escapeHtml(a.label)}</a>`
              )
              .join("")}</div>`
          : "";
      const chipsHtml =
        Array.isArray(reply.chips) && reply.chips.length > 0
          ? `<div class="chatbot-chips">${reply.chips
              .map(
                (c) =>
                  `<button type="button" class="chatbot-chip" data-chip-query="${escapeHtml(
                    c.query
                  )}">${escapeHtml(c.label)}</button>`
              )
              .join("")}</div>`
          : "";

      wrap.innerHTML = `
        <div class="chatbot-bubble">
          ${titleHtml}
          ${textHtml}
          ${stepsHtml}
          ${actionsHtml}
        </div>
        ${chipsHtml}
      `;
      messagesEl.appendChild(wrap);
      scrollToBottom();
    }

    function appendTypingIndicator() {
      const el = document.createElement("div");
      el.className = "chatbot-msg chatbot-msg-bot chatbot-typing";
      el.innerHTML = `
        <div class="chatbot-bubble">
          <span class="typing-dot"></span>
          <span class="typing-dot"></span>
          <span class="typing-dot"></span>
        </div>
      `;
      messagesEl.appendChild(el);
      scrollToBottom();
      return el;
    }

    function resetConversation() {
      messagesEl.innerHTML = "";
      appendBotMessage(buildWelcomeReply());
    }

    function setChatOpen(openState) {
      isOpen = openState;
      chatWindow.classList.toggle("open", isOpen);
      chatWindow.setAttribute("aria-hidden", String(!isOpen));
      toggleBtn.setAttribute("aria-expanded", String(isOpen));
      root.classList.toggle("is-open", isOpen);
      if (isOpen) {
        if (messagesEl.children.length === 0) {
          resetConversation();
        }
        window.setTimeout(() => chatInput.focus(), 120);
      }
    }

    async function handleUserQuery(queryText, displayLabel = "") {
      const trimmed = (queryText || "").trim();
      if (!trimmed || isBusy) return;
      isBusy = true;

      appendUserMessage(displayLabel || trimmed);
      const typingEl = appendTypingIndicator();

      try {
        const reply = await resolveBotResponse(trimmed);
        window.setTimeout(() => {
          if (typingEl.parentNode) typingEl.parentNode.removeChild(typingEl);
          appendBotMessage(reply);
          isBusy = false;
        }, 180);
      } catch {
        if (typingEl.parentNode) typingEl.parentNode.removeChild(typingEl);
        appendBotMessage(buildWelcomeReply());
        isBusy = false;
      }
    }

    toggleBtn.addEventListener("click", () => setChatOpen(!isOpen));
    closeBtn.addEventListener("click", () => setChatOpen(false));
    resetBtn.addEventListener("click", resetConversation);

    chatForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const val = chatInput.value.trim();
      if (!val) return;
      chatInput.value = "";
      handleUserQuery(val);
    });

    messagesEl.addEventListener("click", (event) => {
      const chipBtn = event.target.closest(".chatbot-chip");
      if (!chipBtn) return;
      const chipQuery = chipBtn.dataset.chipQuery;
      const chipLabel = chipBtn.textContent.trim();
      handleUserQuery(chipQuery, chipLabel);
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && isOpen) {
        setChatOpen(false);
        toggleBtn.focus();
      }
    });

    // Expose controller for programmatic triggers/tests
    window.SahaayaChatbot = {
      open: () => setChatOpen(true),
      close: () => setChatOpen(false),
      ask: (text) => {
        if (!isOpen) setChatOpen(true);
        return handleUserQuery(text);
      }
    };
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initBookingChatbot);
  } else {
    initBookingChatbot();
  }
})();
