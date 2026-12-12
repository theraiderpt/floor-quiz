"use strict";

/* Host-facing changelog for the "What's new" panel on the sign-in screen
   (public/host.html, #whatsNew). Newest entry first.
   Convention (also in CLAUDE.md): whenever a user-facing feature, fix, or
   enhancement ships, add an entry here (or an item to today's entry if one
   already exists for this date). Keep items short and host-facing, no
   internal implementation detail, no file names.
   Each item is either a plain English string or an object keyed by
   language code ({ en, fr, de, es, el, pt, ro }); the panel shows the
   host's own language and falls back to English for anything missing. */
const CHANGELOG = [
  {
    date: "2026-12-12",
    items: [
      {
        en: "New Christmas theme: pick Christmas as a quiz theme to dress up the projector, player phones and self-paced tests with festive colours, falling snow and holiday confetti, or cycle to it from the theme button. Players also get a Santa hat in the character builder.",
        fr: "Nouveau thème Noël : choisissez Noël comme thème de quiz pour habiller le projecteur, les téléphones des joueurs et les tests autonomes aux couleurs des fêtes, avec neige et confettis, ou activez-le depuis le bouton de thème. Les joueurs disposent aussi d'un bonnet de Père Noël pour leur avatar.",
        de: "Neues Weihnachtsthema: Wähle Weihnachten als Quiz-Thema, um Beamer, Handys und Selbstlern-Tests mit festlichen Farben, fallendem Schnee und Weihnachts-Konfetti zu schmücken, oder schalte es über den Theme-Button ein. Spieler bekommen außerdem eine Nikolausmütze im Avatar-Baukasten.",
        es: "Nuevo tema de Navidad: elige Navidad como tema de quiz para vestir el proyector, los móviles y los tests a tu ritmo con colores festivos, nieve y confeti navideño, o cámbialo desde el botón de tema. Los jugadores también tienen un gorro de Papá Noel para su personaje.",
        el: "Νέο θέμα Χριστουγέννων: διάλεξε Χριστούγεννα ως θέμα κουίζ για να ντύσεις τον προβολέα, τα κινητά των παικτών και τα τεστ ελεύθερου ρυθμού με γιορτινά χρώματα, χιόνι και κομφετί, ή άλλαξέ το από το κουμπί θέματος. Οι παίκτες έχουν πλέον και σκουφί Άγιου Βασίλη στον χαρακτήρα τους.",
        pt: "Novo tema de Natal: escolhe Natal como tema do quiz para vestir o projetor, os telemóveis dos jogadores e os testes ao próprio ritmo com cores festivas, neve e confetis de Natal, ou alterna no botão de tema. Os jogadores também ganham um gorro de Pai Natal no criador de personagens.",
        ro: "Temă nouă de Crăciun: alege Crăciun ca temă de quiz pentru a îmbrăca proiectorul, telefoanele jucătorilor și testele în ritm propriu cu culori festive, ninsoare și confetti, sau comută din butonul de temă. Jucătorii au acum și o căciulă de Moș Crăciun în editorul de personaje."
      },
      {
        en: "Self-paced quizzes now show a badge and link shortcut in your library, JSON imports keep slides and YouTube videos, blank number answers are caught before saving, and removing a player mid-question closes early when everyone else has answered.",
        fr: "Les tests autonomes affichent désormais un badge et un raccourci de lien dans votre bibliothèque, l'import JSON conserve les diapositives et vidéos YouTube, les réponses numériques vides sont signalées avant l'enregistrement et retirer un joueur en cours de question la ferme tôt si tous les autres ont répondu.",
        de: "Selbstlern-Tests zeigen in deiner Bibliothek jetzt ein Abzeichen und einen Link-Button, JSON-Importe behalten Folien und YouTube-Videos, leere Zahlenantworten werden vor dem Speichern abgefangen, und das Entfernen eines Spielers während einer Frage schließt sie früh, wenn alle anderen geantwortet haben.",
        es: "Los tests a tu ritmo ahora muestran una etiqueta y acceso directo al enlace en tu biblioteca, las importaciones JSON conservan diapositivas y vídeos de YouTube, las respuestas numéricas vacías se detectan antes de guardar y expulsar a un jugador en mitad de una pregunta la cierra antes si todos los demás respondieron.",
        el: "Τα τεστ ελεύθερου ρυθμού εμφανίζουν πλέον ένδειξη και συντόμευση συνδέσμου στη βιβλιοθήκη, η εισαγωγή JSON διατηρεί διαφάνειες και βίντεο YouTube, οι κενές αριθμητικές απαντήσεις εντοπίζονται πριν την αποθήκευση και η απομάκρυνση παίκτη στη μέση μιας ερώτησης την κλείνει νωρίτερα αν απάντησαν όλοι οι υπόλοιποι.",
        pt: "Os testes ao próprio ritmo passam a mostrar um selo e atalho de ligação na biblioteca, a importação JSON mantém diapositivos e vídeos do YouTube, respostas numéricas vazias são detetadas antes de guardar e remover um jogador a meio de uma pergunta fecha-a cedo se todos os outros já responderam.",
        ro: "Testele în ritm propriu afișează acum o etichetă și un buton de link în bibliotecă, importurile JSON păstrează slide-urile și videoclipurile YouTube, răspunsurile numerice goale sunt prinse înainte de salvare, iar eliminarea unui jucător în timpul unei întrebări o închide devreme dacă toți ceilalți au răspuns."
      }
    ]
  },
  {
    date: "2026-11-28",
    items: [
      {
        en: "Tapping Submit on an empty number box no longer locks in a guess of zero.",
        fr: "Appuyer sur Valider avec une case numérique vide n'enregistre plus une réponse de zéro.",
        de: "Ein Tippen auf Senden bei leerem Zahlenfeld speichert keine Schätzung von null mehr.",
        es: "Pulsar Enviar con la casilla numérica vacía ya no registra una respuesta de cero.",
        el: "Το πάτημα της Υποβολής με κενό αριθμητικό πεδίο δεν καταχωρεί πια απάντηση μηδέν.",
        pt: "Carregar em Submeter com a caixa numérica vazia já não regista uma resposta de zero.",
        ro: "Apăsarea pe Trimite cu caseta numerică goală nu mai înregistrează un răspuns de zero."
      },
      {
        en: "A player you remove from the lobby can no longer rejoin that game under another name.",
        fr: "Un joueur retiré du salon ne peut plus revenir dans cette partie sous un autre nom.",
        de: "Wer aus der Lobby entfernt wurde, kann dem Spiel nicht mehr unter anderem Namen beitreten.",
        es: "Un jugador que saques de la sala ya no puede volver a esa partida con otro nombre.",
        el: "Ένας παίκτης που αφαιρείς από τον χώρο αναμονής δεν μπορεί πια να επιστρέψει στο ίδιο παιχνίδι με άλλο όνομα.",
        pt: "Um jogador que removas do lobby já não pode voltar a esse jogo com outro nome.",
        ro: "Un jucător scos din lobby nu mai poate reveni în acel joc sub alt nume."
      },
      {
        en: "If results ever fail to save, the final screen now says so instead of offering a download that would not work.",
        fr: "Si les résultats ne peuvent pas être enregistrés, l'écran final l'indique au lieu de proposer un téléchargement qui ne fonctionnerait pas.",
        de: "Falls Ergebnisse nicht gespeichert werden können, sagt der Schlussbildschirm das jetzt, statt einen Download anzubieten, der nicht funktioniert.",
        es: "Si los resultados no se pueden guardar, la pantalla final lo indica en lugar de ofrecer una descarga que no funcionaría.",
        el: "Αν τα αποτελέσματα δεν αποθηκευτούν, η τελική οθόνη το λέει αντί να προσφέρει λήψη που δεν θα λειτουργούσε.",
        pt: "Se os resultados não forem guardados, o ecrã final passa a dizê-lo em vez de oferecer uma transferência que não funcionaria.",
        ro: "Dacă rezultatele nu pot fi salvate, ecranul final spune acum acest lucru în loc să ofere o descărcare care nu ar funcționa."
      }
    ]
  },
  {
    date: "2026-11-17",
    items: [
      {
        en: "Format your questions and answers: bold, italic, underline, strikethrough, code, superscript, subscript and bullet lists, from a toolbar above the question (Ctrl+B, Ctrl+I and Ctrl+U work too).",
        fr: "Mettez en forme vos questions et réponses : gras, italique, souligné, barré, code, exposant, indice et listes à puces, depuis une barre d'outils au-dessus de la question (Ctrl+B, Ctrl+I et Ctrl+U fonctionnent aussi).",
        de: "Formatiere Fragen und Antworten: fett, kursiv, unterstrichen, durchgestrichen, Code, hoch- und tiefgestellt sowie Aufzählungen, über eine Leiste über der Frage (Strg+B, Strg+I und Strg+U funktionieren ebenfalls).",
        es: "Da formato a tus preguntas y respuestas: negrita, cursiva, subrayado, tachado, código, superíndice, subíndice y listas con viñetas, desde una barra sobre la pregunta (Ctrl+B, Ctrl+I y Ctrl+U también funcionan).",
        el: "Μορφοποίησε ερωτήσεις και απαντήσεις: έντονα, πλάγια, υπογράμμιση, διαγραφή, κώδικας, εκθέτης, δείκτης και λίστες με κουκκίδες, από μια γραμμή εργαλείων πάνω από την ερώτηση (λειτουργούν και τα Ctrl+B, Ctrl+I και Ctrl+U).",
        pt: "Formata as perguntas e respostas: negrito, itálico, sublinhado, rasurado, código, expoente, índice inferior e listas com marcadores, a partir de uma barra por cima da pergunta (Ctrl+B, Ctrl+I e Ctrl+U também funcionam).",
        ro: "Formatează întrebările și răspunsurile: aldin, cursiv, subliniat, tăiat, cod, exponent, indice și liste cu buline, dintr-o bară deasupra întrebării (funcționează și Ctrl+B, Ctrl+I și Ctrl+U)."
      },
      {
        en: "Add slides or a YouTube video to a question. Export your PowerPoint as a PDF and each page becomes a slide you can step through; a video plays on the main screen, and phones are pointed to it.",
        fr: "Ajoutez un diaporama ou une vidéo YouTube à une question. Exportez votre PowerPoint en PDF et chaque page devient une diapositive que vous pouvez faire défiler ; la vidéo se lit sur l'écran principal et les téléphones y sont renvoyés.",
        de: "Füge einer Frage Folien oder ein YouTube-Video hinzu. Exportiere dein PowerPoint als PDF, und jede Seite wird zu einer Folie zum Durchblättern; das Video läuft auf dem Hauptbildschirm, die Handys verweisen darauf.",
        es: "Añade diapositivas o un vídeo de YouTube a una pregunta. Exporta tu PowerPoint a PDF y cada página será una diapositiva que se puede ir pasando; el vídeo se reproduce en la pantalla principal y los móviles remiten a ella.",
        el: "Πρόσθεσε διαφάνειες ή βίντεο YouTube σε μια ερώτηση. Εξήγαγε το PowerPoint σε PDF και κάθε σελίδα γίνεται διαφάνεια που μπορείς να προχωράς· το βίντεο παίζει στην κύρια οθόνη και τα κινητά παραπέμπουν σε αυτήν.",
        pt: "Adiciona diapositivos ou um vídeo do YouTube a uma pergunta. Exporta o PowerPoint para PDF e cada página passa a ser um diapositivo que podes ir avançando; o vídeo passa no ecrã principal e os telemóveis são encaminhados para lá.",
        ro: "Adaugă diapozitive sau un videoclip YouTube la o întrebare. Exportă PowerPoint-ul în PDF și fiecare pagină devine un diapozitiv pe care îl poți parcurge; videoclipul rulează pe ecranul principal, iar telefoanele sunt îndrumate acolo."
      }
    ]
  },
  {
    date: "2026-11-09",
    items: [
      {
        en: "The final podium now has a drumroll, a hit as each place lands, and a fanfare and crowd cheer for the winner.",
        fr: "Le podium final a désormais un roulement de tambour, un coup à chaque place révélée, puis une fanfare et les acclamations du public pour le gagnant.",
        de: "Das Siegerpodest hat jetzt einen Trommelwirbel, einen Schlag für jeden Platz und für den Sieg eine Fanfare mit Jubel.",
        es: "El podio final tiene ahora redoble de tambor, un golpe al aparecer cada puesto, y fanfarria y ovación para el ganador.",
        el: "Το τελικό βάθρο έχει πλέον τύμπανα, ένα χτύπημα για κάθε θέση, και φανφάρα με επευφημίες για τον νικητή.",
        pt: "O pódio final tem agora rufar de tambores, uma batida a cada lugar revelado, e fanfarra e aplausos para o vencedor.",
        ro: "Podiumul final are acum rafală de tobe, o lovitură la fiecare loc dezvăluit, apoi fanfară și ovații pentru câștigător."
      },
      {
        en: "New demo page: open /demo on any screen to run a short sample quiz on PIN 1234, no sign-in needed. Nothing is saved, and it ends itself after 30 minutes.",
        fr: "Nouvelle page de démo : ouvrez /demo sur n'importe quel écran pour lancer un court quiz d'exemple avec le PIN 1234, sans connexion. Rien n'est enregistré et elle se termine seule après 30 minutes.",
        de: "Neue Demoseite: Öffne /demo auf einem beliebigen Bildschirm für ein kurzes Beispielquiz mit PIN 1234, ganz ohne Anmeldung. Nichts wird gespeichert, und sie endet nach 30 Minuten von selbst.",
        es: "Nueva página de demo: abre /demo en cualquier pantalla para lanzar un quiz de ejemplo corto con el PIN 1234, sin iniciar sesión. No se guarda nada y termina sola a los 30 minutos.",
        el: "Νέα σελίδα demo: άνοιξε το /demo σε οποιαδήποτε οθόνη για ένα σύντομο κουίζ επίδειξης με PIN 1234, χωρίς σύνδεση. Δεν αποθηκεύεται τίποτα και τελειώνει μόνο του μετά από 30 λεπτά.",
        pt: "Nova página de demonstração: abre /demo em qualquer ecrã para correr um quiz de exemplo curto com o PIN 1234, sem iniciar sessão. Nada fica guardado e termina sozinha ao fim de 30 minutos.",
        ro: "Pagină nouă de demonstrație: deschide /demo pe orice ecran pentru un quiz scurt de exemplu cu PIN-ul 1234, fără autentificare. Nu se salvează nimic și se încheie singură după 30 de minute."
      }
    ]
  },
  {
    date: "2026-11-07",
    items: [
      {
        en: "Players' phones no longer contact Google or Giphy: fonts and picked GIFs are now served from CX Quiz itself.",
        fr: "Les téléphones des joueurs ne contactent plus Google ni Giphy : les polices et les GIF choisis sont désormais servis par CX Quiz.",
        de: "Die Handys der Spielenden kontaktieren weder Google noch Giphy: Schriften und ausgewählte GIFs kommen jetzt direkt von CX Quiz.",
        es: "Los móviles de los jugadores ya no contactan con Google ni Giphy: las fuentes y los GIF elegidos se sirven desde CX Quiz.",
        el: "Τα κινητά των παικτών δεν επικοινωνούν πια με Google ή Giphy: οι γραμματοσειρές και τα GIF που επιλέγεις έρχονται πλέον από το CX Quiz.",
        pt: "Os telemóveis dos jogadores deixam de contactar a Google ou o Giphy: os tipos de letra e os GIF escolhidos passam a vir do próprio CX Quiz.",
        ro: "Telefoanele jucătorilor nu mai contactează Google sau Giphy: fonturile și GIF-urile alese vin acum direct de la CX Quiz."
      },
      {
        en: "Game results are deleted automatically after 12 months, and the join screen tells players so.",
        fr: "Les résultats des parties sont supprimés automatiquement après 12 mois, et l'écran d'accès l'indique aux joueurs.",
        de: "Spielergebnisse werden nach 12 Monaten automatisch gelöscht, und der Beitrittsbildschirm weist darauf hin.",
        es: "Los resultados de las partidas se borran automáticamente a los 12 meses, y la pantalla de acceso lo indica a los jugadores.",
        el: "Τα αποτελέσματα των παιχνιδιών διαγράφονται αυτόματα μετά από 12 μήνες και η οθόνη εισόδου το λέει στους παίκτες.",
        pt: "Os resultados dos jogos são apagados automaticamente ao fim de 12 meses, e o ecrã de entrada informa os jogadores.",
        ro: "Rezultatele jocurilor se șterg automat după 12 luni, iar ecranul de intrare îi anunță pe jucători."
      },
      {
        en: "Admins can delete a game's results on request and see who changed what in the new Activity tab.",
        fr: "Les admins peuvent supprimer les résultats d'une partie sur demande et voir qui a modifié quoi dans le nouvel onglet Activité.",
        de: "Admins können die Ergebnisse eines Spiels auf Anfrage löschen und im neuen Tab Aktivität sehen, wer was geändert hat.",
        es: "Los admins pueden borrar los resultados de una partida si se solicita y ver quién cambió qué en la nueva pestaña Actividad.",
        el: "Οι διαχειριστές μπορούν να διαγράψουν τα αποτελέσματα ενός παιχνιδιού κατόπιν αιτήματος και να δουν ποιος άλλαξε τι στη νέα καρτέλα Δραστηριότητα.",
        pt: "Os admins podem apagar os resultados de um jogo a pedido e ver quem alterou o quê no novo separador Atividade.",
        ro: "Adminii pot șterge la cerere rezultatele unui joc și pot vedea cine a schimbat ce în noua filă Activitate."
      },
      {
        en: "Fixed: a question could end early when a player answered and then lost their connection.",
        fr: "Corrigé : une question pouvait se terminer trop tôt quand un joueur répondait puis perdait sa connexion.",
        de: "Behoben: Eine Frage konnte zu früh enden, wenn jemand antwortete und danach die Verbindung verlor.",
        es: "Corregido: una pregunta podía terminar antes de tiempo si un jugador respondía y luego perdía la conexión.",
        el: "Διορθώθηκε: μια ερώτηση μπορούσε να τελειώσει νωρίς όταν ένας παίκτης απαντούσε και μετά έχανε τη σύνδεση.",
        pt: "Corrigido: uma pergunta podia terminar antes do tempo quando um jogador respondia e depois perdia a ligação.",
        ro: "Corectat: o întrebare se putea încheia prea devreme când un jucător răspundea și apoi pierdea conexiunea."
      },
      {
        en: "Open-text questions no longer count as 0% in your statistics.",
        fr: "Les questions à réponse libre ne comptent plus comme 0 % dans vos statistiques.",
        de: "Freitextfragen zählen in deiner Statistik nicht mehr als 0 %.",
        es: "Las preguntas de texto libre ya no cuentan como 0 % en tus estadísticas.",
        el: "Οι ερωτήσεις ελεύθερου κειμένου δεν μετράνε πια ως 0% στα στατιστικά σου.",
        pt: "As perguntas de resposta livre deixam de contar como 0% nas tuas estatísticas.",
        ro: "Întrebările cu răspuns liber nu mai contează ca 0% în statisticile tale."
      },
      {
        en: "A lobby closes by itself if its host screen has been gone for 10 minutes.",
        fr: "Une salle d'attente se ferme d'elle-même si l'écran de l'animateur a disparu depuis 10 minutes.",
        de: "Eine Lobby schließt sich von selbst, wenn der Moderationsbildschirm 10 Minuten lang weg ist.",
        es: "Una sala de espera se cierra sola si la pantalla del presentador lleva 10 minutos desconectada.",
        el: "Μια αίθουσα αναμονής κλείνει μόνη της αν η οθόνη του παρουσιαστή λείπει για 10 λεπτά.",
        pt: "Uma sala de espera fecha sozinha se o ecrã do anfitrião estiver desligado há 10 minutos.",
        ro: "O sală de așteptare se închide singură dacă ecranul gazdei lipsește de 10 minute."
      },
      {
        en: "\"Game already started\" and \"game full\" messages now appear in each player's language.",
        fr: "Les messages « partie déjà commencée » et « partie complète » s'affichent désormais dans la langue de chaque joueur.",
        de: "Die Meldungen „Spiel läuft bereits“ und „Spiel ist voll“ erscheinen jetzt in der Sprache der Spielenden.",
        es: "Los mensajes «la partida ya empezó» y «partida llena» aparecen ahora en el idioma de cada jugador.",
        el: "Τα μηνύματα «το παιχνίδι έχει ήδη ξεκινήσει» και «το παιχνίδι είναι γεμάτο» εμφανίζονται πλέον στη γλώσσα κάθε παίκτη.",
        pt: "As mensagens «o jogo já começou» e «jogo cheio» aparecem agora na língua de cada jogador.",
        ro: "Mesajele „jocul a început deja” și „jocul este plin” apar acum în limba fiecărui jucător."
      }
    ]
  },
  {
    date: "2026-11-06",
    items: [
      {
        en: "Players can build a silly character before joining, headset included. It shows in the lobby, on the leaderboard and on the podium.",
        fr: "Les joueurs peuvent créer un personnage rigolo avant de rejoindre, casque inclus. Il apparaît dans la salle d'attente, au classement et sur le podium.",
        de: "Spielende können vor dem Beitritt eine lustige Figur gestalten, Headset inklusive. Sie erscheint in der Lobby, in der Rangliste und auf dem Podest.",
        es: "Los jugadores pueden crear un personaje divertido antes de unirse, con auriculares incluidos. Aparece en la sala de espera, en la clasificación y en el podio.",
        el: "Οι παίκτες μπορούν να φτιάξουν έναν αστείο χαρακτήρα πριν μπουν, με ακουστικά. Εμφανίζεται στην αίθουσα αναμονής, στην κατάταξη και στο βάθρο.",
        pt: "Os jogadores podem criar uma personagem divertida antes de entrar, com auscultadores incluídos. Aparece na sala de espera, na classificação e no pódio.",
        ro: "Jucătorii își pot crea un personaj amuzant înainte să intre, cu căști incluse. Apare în sala de așteptare, în clasament și pe podium."
      },
      {
        en: "Background music now plays on the projector during questions. The speaker button mutes it.",
        fr: "Une musique de fond joue désormais sur le projecteur pendant les questions. Le bouton haut-parleur la coupe.",
        de: "Während der Fragen läuft jetzt Hintergrundmusik auf dem Projektor. Die Lautsprecher-Taste schaltet sie stumm.",
        es: "Ahora suena música de fondo en el proyector durante las preguntas. El botón del altavoz la silencia.",
        el: "Τώρα παίζει μουσική υπόκρουση στον προβολέα κατά τις ερωτήσεις. Το κουμπί του ηχείου τη σβήνει.",
        pt: "Passa a tocar música de fundo no projetor durante as perguntas. O botão do altifalante silencia-a.",
        ro: "Acum se aude muzică de fundal pe proiector în timpul întrebărilor. Butonul de difuzor o oprește."
      }
    ]
  },
  {
    date: "2026-11-01",
    items: [
      "Players who drop off and come back now see their rank movement measured from the previous question.",
      "Reloading the projector page during a game keeps a dark quiz dark, even if the browser lost its saved copy.",
      "After a discussion (text) question, players now see their rank and how far they are from the next place, like after any other question."
    ]
  },
  {
    date: "2026-10-26",
    items: [
      {
        en: "A brighter, more playful look for players and the projector, with bold colour tiles and sticker-style buttons.",
        fr: "Un nouveau look plus lumineux et plus ludique pour les joueurs et le projecteur, avec des tuiles colorées et des boutons façon autocollant.",
        de: "Ein helleres, verspielteres Design für Spielende und Projektor, mit kräftigen Farbkacheln und Aufkleber-Buttons.",
        es: "Un aspecto más brillante y divertido para jugadores y proyector, con fichas de colores y botones estilo pegatina.",
        el: "Πιο φωτεινή και παιχνιδιάρικη εμφάνιση για παίκτες και προβολέα, με έντονα χρωματιστά πλακίδια και κουμπιά τύπου αυτοκόλλητου.",
        pt: "Um visual mais brilhante e divertido para jogadores e projetor, com blocos coloridos e botões estilo autocolante.",
        ro: "Un aspect mai luminos și mai jucăuș pentru jucători și proiector, cu plăci colorate și butoane în stil autocolant."
      },
      {
        en: "Players now see how far they moved up or down, their answer streak and the top 3 right on their phones.",
        fr: "Les joueurs voient maintenant sur leur téléphone leur progression au classement, leur série de bonnes réponses et le top 3.",
        de: "Spielende sehen jetzt direkt auf dem Handy, wie weit sie auf- oder abgestiegen sind, ihre Serie und die Top 3.",
        es: "Los jugadores ahora ven en su móvil cuántos puestos subieron o bajaron, su racha y el top 3.",
        el: "Οι παίκτες βλέπουν πλέον στο κινητό τους πόσες θέσεις ανέβηκαν ή έπεσαν, τη σειρά σωστών απαντήσεων και την πρώτη τριάδα.",
        pt: "Os jogadores passam a ver no telemóvel quantos lugares subiram ou desceram, a sua sequência e o top 3.",
        ro: "Jucătorii văd acum pe telefon câte locuri au urcat sau coborât, seria de răspunsuri corecte și top 3."
      },
      {
        en: "The final podium now builds up from third place to first.",
        fr: "Le podium final se construit désormais de la troisième à la première place.",
        de: "Das Siegerpodest baut sich jetzt vom dritten bis zum ersten Platz auf.",
        es: "El podio final ahora se construye desde el tercer puesto hasta el primero.",
        el: "Το τελικό βάθρο χτίζεται πλέον από την τρίτη θέση μέχρι την πρώτη.",
        pt: "O pódio final passa a ser construído do terceiro ao primeiro lugar.",
        ro: "Podiumul final se construiește acum de la locul trei până la primul."
      },
      {
        en: "A quiz can now start light or dark on the projector. Pick it in the quiz setup.",
        fr: "Un quiz peut maintenant démarrer en mode clair ou sombre sur le projecteur. Choisissez-le dans la configuration du quiz.",
        de: "Ein Quiz kann jetzt hell oder dunkel auf dem Projektor starten. Wähle es in den Quiz-Einstellungen.",
        es: "Un quiz ahora puede empezar en claro u oscuro en el proyector. Elígelo en la configuración del quiz.",
        el: "Ένα κουίζ μπορεί πλέον να ξεκινά σε φωτεινό ή σκούρο θέμα στον προβολέα. Επίλεξέ το στις ρυθμίσεις του κουίζ.",
        pt: "Um quiz pode agora começar em claro ou escuro no projetor. Escolha-o na configuração do quiz.",
        ro: "Un quiz poate începe acum în mod luminos sau întunecat pe proiector. Alege-l în setările quizului."
      }
    ]
  },
  {
    date: "2026-10-22",
    items: [
      {
        en: "Forgot your password, or did your invite link expire? Use \"Ask for a new link\" on the sign-in screen and an admin will send you a fresh one.",
        fr: "Mot de passe oublié ou lien d'invitation expiré ? Utilisez « Demander un nouveau lien » sur l'écran de connexion et un administrateur vous en enverra un.",
        de: "Passwort vergessen oder Einladungslink abgelaufen? Nutze auf dem Anmeldebildschirm \"Neuen Link anfordern\", und ein Admin schickt dir einen neuen.",
        es: "¿Olvidaste la contraseña o caducó tu enlace de invitación? Usa \"Pide un enlace nuevo\" en la pantalla de acceso y un administrador te enviará uno.",
        el: "Ξέχασες τον κωδικό ή έληξε ο σύνδεσμος πρόσκλησης; Πάτα \"Ζήτα νέο σύνδεσμο\" στην οθόνη σύνδεσης και ένας διαχειριστής θα σου στείλει νέο.",
        pt: "Esqueceu a palavra-passe ou o link de convite expirou? Use \"Peça um novo link\" no ecrã de início de sessão e um administrador enviará-lhe um novo.",
        ro: "Ai uitat parola sau a expirat linkul de invitație? Folosește \"Cere un link nou\" pe ecranul de autentificare și un administrator îți va trimite unul."
      },
      {
        en: "When a game ends, the results (summary and a CSV file) are emailed to you automatically.",
        fr: "À la fin d'une partie, les résultats (résumé et fichier CSV) vous sont envoyés automatiquement par e-mail.",
        de: "Nach Spielende werden die Ergebnisse (Zusammenfassung und CSV-Datei) automatisch per E-Mail an dich gesendet.",
        es: "Al terminar una partida, los resultados (resumen y archivo CSV) se te envían automáticamente por correo.",
        el: "Όταν τελειώνει ένα παιχνίδι, τα αποτελέσματα (περίληψη και αρχείο CSV) σου στέλνονται αυτόματα με email.",
        pt: "Quando um jogo termina, os resultados (resumo e ficheiro CSV) são enviados automaticamente para o seu email.",
        ro: "La finalul unui joc, rezultatele (rezumat și fișier CSV) îți sunt trimise automat prin email."
      },
      {
        en: "New invite and password-reset links are now emailed to you automatically.",
        fr: "Les nouveaux liens d'invitation et de réinitialisation du mot de passe vous sont désormais envoyés automatiquement par e-mail.",
        de: "Neue Einladungs- und Passwort-Zurücksetzen-Links werden dir jetzt automatisch per E-Mail geschickt.",
        es: "Los nuevos enlaces de invitación y de restablecimiento de contraseña ahora se envían automáticamente por correo.",
        el: "Οι νέοι σύνδεσμοι πρόσκλησης και επαναφοράς κωδικού σού στέλνονται πλέον αυτόματα με email.",
        pt: "Os novos links de convite e de redefinição da palavra-passe passam a ser enviados automaticamente por email.",
        ro: "Noile linkuri de invitație și de resetare a parolei îți sunt acum trimise automat prin email."
      }
    ]
  },
  {
    date: "2026-10-04",
    items: [
      {
        en: "Signing in from a shared office network no longer locks colleagues out: only wrong passwords count against the limit.",
        fr: "Se connecter depuis un réseau de bureau partagé ne bloque plus les collègues : seuls les mots de passe erronés comptent dans la limite.",
        de: "Die Anmeldung aus einem gemeinsamen Büronetzwerk sperrt Kolleginnen und Kollegen nicht mehr aus: nur falsche Passwörter zählen zum Limit.",
        es: "Iniciar sesión desde una red de oficina compartida ya no bloquea a los compañeros: solo las contraseñas incorrectas cuentan para el límite.",
        el: "Η σύνδεση από κοινό δίκτυο γραφείου δεν κλειδώνει πια τους συναδέλφους: μόνο οι λανθασμένοι κωδικοί προσμετρούν στο όριο.",
        pt: "Iniciar sessão numa rede de escritório partilhada já não bloqueia os colegas: só as palavras-passe erradas contam para o limite.",
        ro: "Autentificarea dintr-o rețea de birou comună nu mai blochează colegii: doar parolele greșite contează pentru limită."
      },
      {
        en: "Security tightening: a password reset now signs out older sessions, a disabled host's self-paced links stop working, and very busy self-paced quizzes ask people to retry instead of slowing everything down.",
        fr: "Sécurité renforcée : une réinitialisation de mot de passe déconnecte les anciennes sessions, les liens en autonomie d'un hôte désactivé cessent de fonctionner, et les quiz en autonomie très sollicités demandent de réessayer au lieu de tout ralentir.",
        de: "Mehr Sicherheit: Ein Passwort-Reset beendet ältere Sitzungen, selbstgesteuerte Links eines deaktivierten Hosts funktionieren nicht mehr, und stark ausgelastete selbstgesteuerte Quizze bitten um einen neuen Versuch, statt alles zu verlangsamen.",
        es: "Más seguridad: restablecer la contraseña cierra las sesiones anteriores, los enlaces a ritmo propio de un anfitrión desactivado dejan de funcionar y los cuestionarios a ritmo propio muy concurridos piden reintentar en lugar de ralentizarlo todo.",
        el: "Πιο ασφαλές: η επαναφορά κωδικού αποσυνδέει παλαιότερες συνεδρίες, οι σύνδεσμοι με δικό σου ρυθμό ενός απενεργοποιημένου διοργανωτή παύουν να λειτουργούν και τα πολυσύχναστα κουίζ ζητούν νέα προσπάθεια αντί να επιβραδύνουν τα πάντα.",
        pt: "Mais segurança: repor a palavra-passe termina as sessões anteriores, as ligações ao próprio ritmo de um anfitrião desativado deixam de funcionar e os questionários ao próprio ritmo muito concorridos pedem nova tentativa em vez de abrandar tudo.",
        ro: "Securitate sporită: resetarea parolei închide sesiunile mai vechi, linkurile în ritm propriu ale unui gazdă dezactivat nu mai funcționează, iar chestionarele foarte aglomerate cer o nouă încercare în loc să încetinească totul."
      }
    ]
  },
  {
    date: "2026-10-02",
    items: [
      {
        en: "Self-paced quizzes now work for a whole class on one office network: trainees no longer get blocked part-way through.",
        fr: "Les quiz en autonomie fonctionnent désormais pour toute une classe sur le même réseau de bureau : les stagiaires ne sont plus bloqués en cours de route.",
        de: "Selbstgesteuerte Quizze funktionieren jetzt für eine ganze Gruppe im selben Büronetzwerk: Teilnehmende werden nicht mehr mittendrin gesperrt.",
        es: "Los cuestionarios a ritmo propio ya funcionan para toda una clase en la misma red de oficina: los alumnos ya no se bloquean a mitad del cuestionario.",
        el: "Τα κουίζ με δικό σου ρυθμό λειτουργούν πλέον για μια ολόκληρη τάξη στο ίδιο δίκτυο γραφείου: οι εκπαιδευόμενοι δεν μπλοκάρονται πια στη μέση.",
        pt: "Os questionários ao próprio ritmo já funcionam para uma turma inteira na mesma rede de escritório: os formandos já não ficam bloqueados a meio.",
        ro: "Chestionarele în ritm propriu funcționează acum pentru o clasă întreagă din aceeași rețea de birou: cursanții nu mai sunt blocați pe parcurs."
      },
      {
        en: "Security tightening: repeated wrong game PINs are now throttled, a disabled host can no longer be re-enabled through an old invite link, and unused uploaded pictures are cleaned up automatically.",
        fr: "Sécurité renforcée : les PIN erronés répétés sont limités, un hôte désactivé ne peut plus être réactivé via une ancienne invitation, et les images téléversées inutilisées sont nettoyées automatiquement.",
        de: "Mehr Sicherheit: Wiederholte falsche Spiel-PINs werden gebremst, ein deaktivierter Host lässt sich nicht mehr über einen alten Einladungslink reaktivieren, und ungenutzte hochgeladene Bilder werden automatisch entfernt.",
        es: "Más seguridad: los PIN erróneos repetidos se limitan, un anfitrión desactivado ya no puede reactivarse con una invitación antigua y las imágenes subidas sin usar se eliminan automáticamente.",
        el: "Πιο ασφαλές: τα επαναλαμβανόμενα λάθος PIN περιορίζονται, ένας απενεργοποιημένος διοργανωτής δεν μπορεί πια να ενεργοποιηθεί ξανά με παλιά πρόσκληση και οι αχρησιμοποίητες εικόνες καθαρίζονται αυτόματα.",
        pt: "Mais segurança: PINs errados repetidos são limitados, um anfitrião desativado já não pode ser reativado por um convite antigo e as imagens carregadas sem uso são removidas automaticamente.",
        ro: "Securitate sporită: PIN-urile greșite repetate sunt limitate, o gazdă dezactivată nu mai poate fi reactivată printr-o invitație veche, iar imaginile încărcate și nefolosite sunt șterse automat."
      }
    ]
  },
  {
    date: "2026-10-01",
    items: [
      {
        en: "CX Quiz now speaks French, German, Spanish, Greek, Portuguese and Romanian. Use the language button in the bottom-left corner of any screen.",
        fr: "CX Quiz parle maintenant français, allemand, espagnol, grec, portugais et roumain. Utilisez le bouton de langue en bas à gauche de chaque écran.",
        de: "CX Quiz spricht jetzt Französisch, Deutsch, Spanisch, Griechisch, Portugiesisch und Rumänisch. Nutze die Sprachauswahl unten links auf jedem Bildschirm.",
        es: "CX Quiz ya habla francés, alemán, español, griego, portugués y rumano. Usa el botón de idioma en la esquina inferior izquierda de cualquier pantalla.",
        el: "Το CX Quiz μιλάει πλέον γαλλικά, γερμανικά, ισπανικά, ελληνικά, πορτογαλικά και ρουμανικά. Χρησιμοποίησε το κουμπί γλώσσας κάτω αριστερά σε κάθε οθόνη.",
        pt: "O CX Quiz já fala francês, alemão, espanhol, grego, português e romeno. Use o botão de idioma no canto inferior esquerdo de qualquer ecrã.",
        ro: "CX Quiz vorbește acum franceză, germană, spaniolă, greacă, portugheză și română. Folosește butonul de limbă din colțul din stânga jos al oricărui ecran."
      },
      {
        en: "Every phone picks its own language, so players who read different languages can join the same game. Your questions are shown exactly as you wrote them.",
        fr: "Chaque téléphone choisit sa propre langue : des joueurs qui lisent des langues différentes peuvent rejoindre la même partie. Vos questions s'affichent exactement comme vous les avez écrites.",
        de: "Jedes Handy wählt seine eigene Sprache, so können Spieler mit verschiedenen Sprachen am selben Spiel teilnehmen. Deine Fragen erscheinen genau so, wie du sie geschrieben hast.",
        es: "Cada móvil elige su propio idioma, así que jugadores que leen idiomas distintos pueden unirse a la misma partida. Tus preguntas se muestran tal como las escribiste.",
        el: "Κάθε κινητό διαλέγει τη δική του γλώσσα, ώστε παίκτες που διαβάζουν διαφορετικές γλώσσες να παίζουν στο ίδιο παιχνίδι. Οι ερωτήσεις σου εμφανίζονται ακριβώς όπως τις έγραψες.",
        pt: "Cada telemóvel escolhe o seu idioma, por isso jogadores que leem idiomas diferentes podem entrar no mesmo jogo. As suas perguntas aparecem exatamente como as escreveu.",
        ro: "Fiecare telefon își alege propria limbă, așa că jucători care citesc limbi diferite pot intra în același joc. Întrebările tale apar exact cum le-ai scris."
      },
      {
        en: "Downloaded results (CSV) use the language your console is set to.",
        fr: "Les résultats téléchargés (CSV) utilisent la langue de votre console.",
        de: "Heruntergeladene Ergebnisse (CSV) verwenden die Sprache deiner Konsole.",
        es: "Los resultados descargados (CSV) usan el idioma de tu consola.",
        el: "Τα αποτελέσματα που κατεβάζεις (CSV) είναι στη γλώσσα της κονσόλας σου.",
        pt: "Os resultados transferidos (CSV) usam o idioma da sua consola.",
        ro: "Rezultatele descărcate (CSV) folosesc limba consolei tale."
      },
      {
        en: "Fixed a problem where a malformed message from one device could end every game in progress.",
        fr: "Correction d'un problème où un message mal formé envoyé par un appareil pouvait interrompre toutes les parties en cours.",
        de: "Behoben: Eine fehlerhafte Nachricht von einem Gerät konnte alle laufenden Spiele beenden.",
        es: "Corregido un problema por el que un mensaje mal formado de un dispositivo podía cortar todas las partidas en curso.",
        el: "Διορθώθηκε πρόβλημα όπου ένα λανθασμένο μήνυμα από μία συσκευή μπορούσε να τερματίσει όλα τα παιχνίδια σε εξέλιξη.",
        pt: "Corrigido um problema em que uma mensagem malformada de um dispositivo podia terminar todos os jogos a decorrer.",
        ro: "Am rezolvat o problemă prin care un mesaj greșit de pe un dispozitiv putea opri toate jocurile în desfășurare."
      },
      {
        en: "If the host screen loses its connection or is reloaded mid-game, it picks up exactly where the room is, instead of freezing.",
        fr: "Si l'écran de l'animateur perd la connexion ou est rechargé en pleine partie, il reprend exactement là où en est la salle, au lieu de se figer.",
        de: "Verliert der Moderationsbildschirm mitten im Spiel die Verbindung oder wird neu geladen, macht er genau dort weiter, wo der Raum gerade ist, statt einzufrieren.",
        es: "Si la pantalla del presentador pierde la conexión o se recarga en mitad de la partida, continúa justo donde está la sala, en lugar de quedarse congelada.",
        el: "Αν η οθόνη του παρουσιαστή χάσει τη σύνδεση ή ανανεωθεί στη μέση του παιχνιδιού, συνεχίζει ακριβώς από εκεί που βρίσκεται η αίθουσα, αντί να παγώνει.",
        pt: "Se o ecrã do anfitrião perder a ligação ou for recarregado a meio do jogo, retoma exatamente onde a sala está, em vez de ficar parado.",
        ro: "Dacă ecranul gazdei pierde conexiunea sau este reîncărcat în timpul jocului, continuă exact de unde a rămas sala, în loc să înghețe."
      },
      {
        en: "Cancelling a lobby no longer counts as a played game in your history and dashboard, and players are told the game was cancelled.",
        fr: "Annuler une salle ne compte plus comme une partie jouée dans l'historique et le tableau de bord, et les joueurs sont prévenus de l'annulation.",
        de: "Eine abgebrochene Lobby zählt nicht mehr als gespieltes Spiel in Verlauf und Dashboard, und die Spieler erfahren, dass abgebrochen wurde.",
        es: "Cancelar una sala ya no cuenta como partida jugada en el historial ni en el panel, y los jugadores reciben aviso de la cancelación.",
        el: "Η ακύρωση αίθουσας δεν μετράει πλέον ως παιχνίδι στο ιστορικό και στον πίνακα, και οι παίκτες ενημερώνονται για την ακύρωση.",
        pt: "Cancelar uma sala já não conta como jogo realizado no histórico e no painel, e os jogadores são avisados do cancelamento.",
        ro: "Anularea unei săli nu mai apare ca joc jucat în istoric și în panou, iar jucătorii află că jocul a fost anulat."
      },
      {
        en: "Players who reload their phone after answering see their answer locked in, instead of being asked again.",
        fr: "Les joueurs qui rechargent leur téléphone après avoir répondu voient leur réponse validée, au lieu d'être interrogés à nouveau.",
        de: "Spieler, die ihr Handy nach dem Antworten neu laden, sehen ihre Antwort als gespeichert, statt erneut gefragt zu werden.",
        es: "Los jugadores que recargan el móvil después de responder ven su respuesta registrada, en lugar de volver a preguntarles.",
        el: "Οι παίκτες που ανανεώνουν το κινητό τους αφού απαντήσουν βλέπουν την απάντησή τους καταγεγραμμένη, αντί να ερωτηθούν ξανά.",
        pt: "Os jogadores que recarregam o telemóvel depois de responder veem a resposta registada, em vez de voltarem a ser questionados.",
        ro: "Jucătorii care își reîncarcă telefonul după ce au răspuns își văd răspunsul înregistrat, în loc să fie întrebați din nou."
      },
      {
        en: "In self-paced tests, an answer that fails to send can simply be tried again.",
        fr: "Dans les tests en autonomie, une réponse qui n'a pas pu être envoyée peut simplement être renvoyée.",
        de: "In Tests im eigenen Tempo lässt sich eine Antwort, die nicht gesendet werden konnte, einfach erneut abschicken.",
        es: "En los tests a tu ritmo, una respuesta que no se pudo enviar se puede volver a intentar sin más.",
        el: "Στα τεστ με δικό σου ρυθμό, μια απάντηση που δεν στάλθηκε μπορεί απλώς να ξανασταλεί.",
        pt: "Nos testes ao seu ritmo, uma resposta que não foi enviada pode simplesmente ser reenviada.",
        ro: "În testele în ritmul tău, un răspuns care nu a putut fi trimis poate fi pur și simplu retrimis."
      },
      {
        en: "Importing a quiz you exported keeps every question type, picture and setting.",
        fr: "Importer un quiz que vous avez exporté conserve tous les types de questions, les images et les réglages.",
        de: "Beim Import eines exportierten Quiz bleiben alle Fragetypen, Bilder und Einstellungen erhalten.",
        es: "Al importar un quiz que exportaste se conservan todos los tipos de pregunta, imágenes y ajustes.",
        el: "Η εισαγωγή ενός κουίζ που εξήγαγες διατηρεί όλους τους τύπους ερωτήσεων, τις εικόνες και τις ρυθμίσεις.",
        pt: "Importar um quiz que exportou mantém todos os tipos de pergunta, imagens e definições.",
        ro: "Importarea unui quiz exportat păstrează toate tipurile de întrebări, imaginile și setările."
      },
      {
        en: "Downloaded results are safe to open in Excel, even when a player's name starts with = or +.",
        fr: "Les résultats téléchargés s'ouvrent sans risque dans Excel, même si le nom d'un joueur commence par = ou +.",
        de: "Heruntergeladene Ergebnisse lassen sich gefahrlos in Excel öffnen, auch wenn ein Spielername mit = oder + beginnt.",
        es: "Los resultados descargados se abren sin riesgo en Excel, aunque el nombre de un jugador empiece por = o +.",
        el: "Τα αποτελέσματα που κατεβάζεις ανοίγουν με ασφάλεια στο Excel, ακόμα κι αν το όνομα ενός παίκτη ξεκινά με = ή +.",
        pt: "Os resultados transferidos abrem em segurança no Excel, mesmo que o nome de um jogador comece por = ou +.",
        ro: "Rezultatele descărcate se deschid în siguranță în Excel, chiar dacă numele unui jucător începe cu = sau +."
      },
      {
        en: "Layout fixes: buttons are centred where they should be, and the countdown on phones is a slim bar again.",
        fr: "Corrections de mise en page : les boutons sont centrés comme prévu et le compte à rebours sur téléphone redevient une barre fine.",
        de: "Layout-Korrekturen: Schaltflächen sind wieder zentriert, und der Countdown auf dem Handy ist wieder ein schmaler Balken.",
        es: "Arreglos de diseño: los botones vuelven a estar centrados y la cuenta atrás en el móvil vuelve a ser una barra fina.",
        el: "Διορθώσεις διάταξης: τα κουμπιά είναι κεντραρισμένα όπου πρέπει και η αντίστροφη μέτρηση στο κινητό είναι ξανά μια λεπτή μπάρα.",
        pt: "Correções de layout: os botões voltam a estar centrados e a contagem decrescente no telemóvel volta a ser uma barra fina.",
        ro: "Corecturi de aspect: butoanele sunt centrate unde trebuie, iar numărătoarea inversă de pe telefon este din nou o bară subțire."
      }
    ]
  },
  {
    date: "2026-09-18",
    items: [
      {
        en: "Pictures and GIFs on a question now show on every player's phone, not just the host screen.",
        fr: "Les images et GIF d'une question s'affichent maintenant sur le téléphone de chaque joueur, pas seulement sur l'écran de l'animateur.",
        de: "Bilder und GIFs einer Frage erscheinen jetzt auf jedem Spielerhandy, nicht nur auf dem Moderationsbildschirm.",
        es: "Las imágenes y GIF de una pregunta ahora se ven en el móvil de cada jugador, no solo en la pantalla del presentador.",
        el: "Οι εικόνες και τα GIF μιας ερώτησης εμφανίζονται πλέον στο κινητό κάθε παίκτη, όχι μόνο στην οθόνη του παρουσιαστή.",
        pt: "As imagens e GIF de uma pergunta aparecem agora no telemóvel de cada jogador, não só no ecrã do anfitrião.",
        ro: "Imaginile și GIF-urile unei întrebări apar acum pe telefonul fiecărui jucător, nu doar pe ecranul gazdei."
      },
      {
        en: "GIFs stay animated instead of freezing into a still image when added to a question.",
        fr: "Les GIF restent animés au lieu de se figer en image fixe quand on les ajoute à une question.",
        de: "GIFs bleiben animiert, statt beim Hinzufügen zu einem Standbild zu erstarren.",
        es: "Los GIF siguen animados en lugar de quedarse congelados al añadirlos a una pregunta.",
        el: "Τα GIF παραμένουν κινούμενα αντί να παγώνουν σε στατική εικόνα όταν τα προσθέτεις σε ερώτηση.",
        pt: "Os GIF continuam animados em vez de ficarem congelados quando são adicionados a uma pergunta.",
        ro: "GIF-urile rămân animate în loc să înghețe într-o imagine statică atunci când le adaugi la o întrebare."
      },
      {
        en: "Search and add GIFs from Giphy right in the question editor.",
        fr: "Recherchez et ajoutez des GIF Giphy directement dans l'éditeur de questions.",
        de: "GIFs von Giphy direkt im Frageneditor suchen und hinzufügen.",
        es: "Busca y añade GIF de Giphy directamente en el editor de preguntas.",
        el: "Αναζήτηση και προσθήκη GIF από το Giphy απευθείας στον επεξεργαστή ερωτήσεων.",
        pt: "Pesquise e adicione GIF do Giphy diretamente no editor de perguntas.",
        ro: "Caută și adaugă GIF-uri de pe Giphy direct din editorul de întrebări."
      },
      {
        en: "The host screen calls out the fastest correct answer after each question.",
        fr: "L'écran de l'animateur annonce la bonne réponse la plus rapide après chaque question.",
        de: "Der Moderationsbildschirm zeigt nach jeder Frage die schnellste richtige Antwort.",
        es: "La pantalla del presentador destaca el acierto más rápido después de cada pregunta.",
        el: "Η οθόνη του παρουσιαστή αναδεικνύει την ταχύτερη σωστή απάντηση μετά από κάθε ερώτηση.",
        pt: "O ecrã do anfitrião destaca a resposta certa mais rápida depois de cada pergunta.",
        ro: "Ecranul gazdei anunță cel mai rapid răspuns corect după fiecare întrebare."
      },
      {
        en: "Added sound: a countdown tick, a reveal chime, and a podium fanfare on the host screen, plus correct/incorrect sounds in self-paced quizzes.",
        fr: "Nouveaux sons : tic-tac du compte à rebours, carillon de révélation et fanfare du podium sur l'écran de l'animateur, plus des sons bonne/mauvaise réponse dans les quiz en autonomie.",
        de: "Neue Sounds: Countdown-Ticken, Auflösungs-Gong und Siegerfanfare auf dem Moderationsbildschirm, dazu Richtig/Falsch-Töne in Tests im eigenen Tempo.",
        es: "Nuevos sonidos: tictac de cuenta atrás, campanilla al revelar y fanfarria del podio en la pantalla del presentador, además de sonidos de acierto/fallo en los quizzes a tu ritmo.",
        el: "Νέοι ήχοι: χτύπος αντίστροφης μέτρησης, ήχος αποκάλυψης και φανφάρα βάθρου στην οθόνη του παρουσιαστή, καθώς και ήχοι σωστού/λάθους στα κουίζ με δικό σου ρυθμό.",
        pt: "Novos sons: tique-taque da contagem decrescente, toque de revelação e fanfarra do pódio no ecrã do anfitrião, além de sons de certo/errado nos quizzes ao seu ritmo.",
        ro: "Sunete noi: ticăitul numărătorii inverse, un clinchet la dezvăluire și o fanfară la podium pe ecranul gazdei, plus sunete pentru corect/greșit în quizurile în ritmul tău."
      },
      {
        en: "Players get a small confetti moment when they're on a correct-answer streak.",
        fr: "Les joueurs ont droit à quelques confettis quand ils enchaînent les bonnes réponses.",
        de: "Spieler bekommen ein bisschen Konfetti, wenn sie eine Serie richtiger Antworten haben.",
        es: "Los jugadores reciben un poco de confeti cuando encadenan aciertos.",
        el: "Οι παίκτες παίρνουν λίγο κομφετί όταν έχουν σερί σωστών απαντήσεων.",
        pt: "Os jogadores recebem um pouco de confetti quando estão numa série de respostas certas.",
        ro: "Jucătorii primesc puține confetti când au o serie de răspunsuri corecte."
      }
    ]
  }
];

/* Shown on the sign-in screen only, capped to the most recent releases so
   it never grows into a wall of text a host has to scroll past to sign in. */
const MAX_RELEASES_SHOWN = 3;

function renderChangelog() {
  const wrap = document.getElementById("whatsNew");
  const list = document.getElementById("whatsNewList");
  if (!wrap || !list || !CHANGELOG.length) return;
  const lang = window.I18N?.lang || "en";
  const textOf = item => (typeof item === "string" ? item : item[lang] || item.en);

  list.innerHTML = "";
  CHANGELOG.slice(0, MAX_RELEASES_SHOWN).forEach(release => {
    const block = document.createElement("div");
    block.className = "whatsnew-release";
    const date = document.createElement("p");
    date.className = "whatsnew-date";
    date.textContent = release.date;
    block.appendChild(date);
    const ul = document.createElement("ul");
    release.items.forEach(item => {
      const li = document.createElement("li");
      li.textContent = textOf(item);
      ul.appendChild(li);
    });
    block.appendChild(ul);
    list.appendChild(block);
  });
  wrap.hidden = false;
}

document.addEventListener("DOMContentLoaded", renderChangelog);
document.addEventListener("langchange", renderChangelog);
