/* ==========================================================================
   SAHAAYA — Homepage Controller
   Script: js/main.js
   Handles sticky navigation, scroll reveal, service filters,
   How It Works tabs, FAQ accordion, and Contact form submission.
   ========================================================================== */

(() => {
  "use strict";

  document.documentElement.classList.add("js-enabled");

  const header = document.getElementById("siteHeader");
  const navToggle = document.getElementById("navToggle");
  const navMenu = document.getElementById("navMenu");
  const navLinks = document.querySelectorAll(".nav-link");
  const backToTop = document.getElementById("backToTop");
  const toastEl = document.getElementById("toast");

  let toastTimeout = null;

  /* ---------- 1. Toast Notification Helper ---------- */
  function showToast(message) {
    if (!toastEl) return;
    const textEl = toastEl.querySelector(".toast-message");
    if (textEl) {
      textEl.textContent = message;
    } else {
      toastEl.textContent = message;
    }
    toastEl.classList.add("show");
    window.clearTimeout(toastTimeout);
    toastTimeout = window.setTimeout(() => {
      toastEl.classList.remove("show");
    }, 4000);
  }

  /* ---------- 2. Sticky Header, Scroll Spy & Back-to-Top ---------- */
  const observedSections = document.querySelectorAll("main section[id]");

  function updateScrollUI() {
    const scrollY = window.scrollY;

    if (header) {
      header.classList.toggle("scrolled", scrollY > 16);
    }

    if (backToTop) {
      backToTop.classList.toggle("visible", scrollY > 460);
    }

    let currentId = "home";
    observedSections.forEach((section) => {
      const top = section.offsetTop - 130;
      if (scrollY >= top) {
        currentId = section.id;
      }
    });

    navLinks.forEach((link) => {
      const target = link.getAttribute("href");
      link.classList.toggle("active", target === `#${currentId}`);
    });
  }

  window.addEventListener("scroll", updateScrollUI, { passive: true });
  updateScrollUI();

  if (backToTop) {
    backToTop.addEventListener("click", () => {
      window.scrollTo({ top: 0, behavior: "smooth" });
    });
  }

  /* ---------- 3. Mobile Navigation Drawer ---------- */
  function closeMobileNav() {
    if (!navMenu || !navToggle) return;
    navMenu.classList.remove("open");
    navToggle.setAttribute("aria-expanded", "false");
  }

  if (navToggle && navMenu) {
    navToggle.addEventListener("click", () => {
      const isOpen = navMenu.classList.toggle("open");
      navToggle.setAttribute("aria-expanded", String(isOpen));
    });

    navLinks.forEach((link) => {
      link.addEventListener("click", closeMobileNav);
    });

    document.addEventListener("click", (event) => {
      if (
        navMenu.classList.contains("open") &&
        !navMenu.contains(event.target) &&
        !navToggle.contains(event.target)
      ) {
        closeMobileNav();
      }
    });

    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeMobileNav();
    });
  }

  /* ---------- 4. Scroll Reveal Animations ---------- */
  const revealElements = document.querySelectorAll(".reveal");

  if ("IntersectionObserver" in window && revealElements.length > 0) {
    const revealObserver = new IntersectionObserver(
      (entries, observer) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("in-view");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -30px 0px" }
    );

    revealElements.forEach((el) => revealObserver.observe(el));
  } else {
    revealElements.forEach((el) => el.classList.add("in-view"));
  }

  /* ---------- 5. Service Category Filtering ---------- */
  const filterPills = document.querySelectorAll(".filter-pill");
  const serviceCards = document.querySelectorAll(".service-card");

  filterPills.forEach((pill) => {
    pill.addEventListener("click", () => {
      const category = pill.dataset.filter;

      filterPills.forEach((btn) => {
        btn.classList.remove("active");
        btn.setAttribute("aria-pressed", "false");
      });
      pill.classList.add("active");
      pill.setAttribute("aria-pressed", "true");

      serviceCards.forEach((card) => {
        const cardCategory = card.dataset.category;
        const shouldShow = category === "all" || cardCategory === category;
        card.classList.toggle("is-hidden", !shouldShow);
      });
    });
  });

  /* ---------- 6. How It Works Role Tabs ---------- */
  const hiwTabBtns = document.querySelectorAll(".tab-btn");
  const stepsPanels = document.querySelectorAll(".steps-panel");

  hiwTabBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const targetId = btn.dataset.tab;

      hiwTabBtns.forEach((tab) => {
        tab.classList.remove("active");
        tab.setAttribute("aria-selected", "false");
      });
      btn.classList.add("active");
      btn.setAttribute("aria-selected", "true");

      stepsPanels.forEach((panel) => {
        panel.classList.toggle("active", panel.id === targetId);
      });
    });
  });

  /* ---------- 7. FAQ Accordion ---------- */
  const faqTriggers = document.querySelectorAll(".faq-trigger");

  faqTriggers.forEach((trigger) => {
    trigger.addEventListener("click", () => {
      const item = trigger.closest(".faq-item");
      if (!item) return;
      const willOpen = !item.classList.contains("open");

      document.querySelectorAll(".faq-item").forEach((other) => {
        other.classList.remove("open");
        const otherBtn = other.querySelector(".faq-trigger");
        if (otherBtn) otherBtn.setAttribute("aria-expanded", "false");
      });

      if (willOpen) {
        item.classList.add("open");
        trigger.setAttribute("aria-expanded", "true");
      }
    });
  });

  /* ---------- 8. Contact Form Validation & Inquiry Recording ---------- */
  function showFormFeedback(form, type, message) {
    const feedback = form.querySelector(".form-feedback");
    if (!feedback) return;
    feedback.className = `form-feedback show ${type}`;
    feedback.textContent = message;
  }

  function isValidEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  const contactForm = document.getElementById("contactForm");
  if (contactForm) {
    contactForm.addEventListener("submit", async (event) => {
      event.preventDefault();
      const name = contactForm.querySelector("#contactName").value.trim();
      const email = contactForm.querySelector("#contactEmail").value.trim();
      const topic = contactForm.querySelector("#contactTopic").value;
      const message = contactForm.querySelector("#contactMessage").value.trim();

      if (name.length < 2) {
        showFormFeedback(contactForm, "error", "Please enter your full name.");
        return;
      }
      if (!isValidEmail(email)) {
        showFormFeedback(contactForm, "error", "Please enter a valid email address.");
        return;
      }
      if (message.length < 10) {
        showFormFeedback(
          contactForm,
          "error",
          "Please write a brief message (at least 10 characters)."
        );
        return;
      }

      try {
        if (window.SahaayaFeedback) {
          await window.SahaayaFeedback.submitFeedback({ name, email, topic, message });
        }
        showFormFeedback(
          contactForm,
          "success",
          `Thank you, ${name}. Your "${topic}" inquiry has been saved in SAHAAYA.`
        );
        showToast("Inquiry received! Our SAHAAYA team will respond shortly.");
        contactForm.reset();
      } catch (err) {
        showFormFeedback(
          contactForm,
          "error",
          err.message || "Unable to submit inquiry right now."
        );
      }
    });
  }
})();
