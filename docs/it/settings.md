# Impostazioni

Apri le impostazioni dall'icona dell'estensione. Le modifiche si salvano automaticamente. Scegli tra 12 lingue dell'interfaccia o quella del browser, indipendentemente dalla lingua di traduzione, e un tema chiaro, scuro o di sistema.

La modalità base offre OpenAI, Anthropic e Google. Quella avanzata offre 13 fornitori e conserva chiave, modello, endpoint e ragionamento per fornitore. Cambiando modalità la lingua di destinazione resta la stessa. All'inizio è l'inglese e puoi inserire una lingua personalizzata. La modalità base traduce con modello ed endpoint predefiniti del fornitore e non modifica quelli salvati nella modalità avanzata. Cloudflare AI Gateway mantiene il proprio endpoint perché contiene il tuo ID account.

**Aggiorna modelli** consulta il fornitore; anche cambiare fornitore, chiave o endpoint può caricare l'elenco. Se fallisce, compaiono suggerimenti integrati. Puoi filtrare o inserire un ID. **Valore predefinito** ripristina il singolo campo.

Il pulsante accanto alla selezione, il menu contestuale e la traduzione della pagina applicano la lingua di destinazione e le istruzioni aggiuntive avanzate, per esempio «Mantieni i termini tecnici». Il pulsante indica al modello anche la lingua di origine rilevata.

In modalità avanzata, **Override reasoning** offre `none`, `minimal`, `low`, `medium`, `high`, `xhigh`, inizialmente `low`. Disattivato usa impostazioni economiche per i modelli consigliati e quelle del fornitore per gli altri. I livelli non supportati possono essere ignorati o rifiutati. Qwen Flash disattiva il ragionamento con None e lo attiva con gli altri livelli.  la modalità base non applica l'override. I modelli possono ignorare o rifiutare livelli. Più ragionamento può aumentare costo e attesa. L'estensione non impone un limite ai token di uscita; restano i limiti del fornitore.

Entrambe le modalità includono il pulsante sulla selezione, attivo; mantenere più finestre aperte, disattivo; oscuramento dati sensibili, attivo. La modalità avanzata aggiunge il debug, disattivo. L'oscuramento riconosce alcune email, numeri telefonici, numeri di carta, SSN statunitensi e SIN canadesi, senza garanzie. Il testo oscurato resta tale nella traduzione.

Chiavi e impostazioni in `chrome.storage.sync` possono sincronizzarsi tra dispositivi. Senza debug vengono registrati solo avvisi ed errori, ma gli errori possono contenere testo. Vedi [Privacy](/it/privacy).
