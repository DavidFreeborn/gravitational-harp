// Public-domain pieces, arranged as short loops. Written in ABC notation.
// Melodies and harmonies follow the sources; bass lines marked "arr." are simple
// accompaniments written for this instrument.

export const SCORES = [
  {
    id: 'pachelbel',
    short: 'Pachelbel',
    title: 'Canon in D',
    composer: 'Johann Pachelbel (c. 1680)',
    note: 'The ground bass under the violin line of bars 3–8, played as Pachelbel wrote it: a three-part canon with entries two bars apart. Every two bars of the loop sound as bars 7–8 of the original do. One orbit carries all three violins.',
    abc: `X:1
T:Canon in D
C:Johann Pachelbel
M:4/4
L:1/4
Q:1/4=66
K:D
V:1 name="Violin I"
f e d c | B A B c | d c B A | G F G E | D/F/A/G/ F/D/F/E/ | D/B,/D/A/ G/B/A/G/ |
V:2 name="Violin II"
D/F/A/G/ F/D/F/E/ | D/B,/D/A/ G/B/A/G/ | f e d c | B A B c | d c B A | G F G E |
V:3 name="Violin III"
d c B A | G F G E | D/F/A/G/ F/D/F/E/ | D/B,/D/A/ G/B/A/G/ | f e d c | B A B c |
V:4 name="Basso continuo"
D, A,, B,, F,, | G,, D,, G,, A,, | D, A,, B,, F,, | G,, D,, G,, A,, | D, A,, B,, F,, | G,, D,, G,, A,, |`,
  },
  {
    id: 'frere',
    short: 'traditional round',
    title: 'Frère Jacques',
    composer: 'Traditional round',
    note: 'Four voices entering two bars apart. Every voice plucks the same thirteen strings: the round becomes four planets sharing one orbit.',
    abc: `X:1
T:Frère Jacques
C:Traditional
M:4/4
L:1/8
Q:1/4=108
K:F
V:1 name="Voice 1"
F2G2 A2F2 | F2G2 A2F2 | A2B2 c4 | A2B2 c4 | cdcB A2F2 | cdcB A2F2 | F2C2 F4 | F2C2 F4 |
V:2 name="Voice 2"
F2C2 F4 | F2C2 F4 | F2G2 A2F2 | F2G2 A2F2 | A2B2 c4 | A2B2 c4 | cdcB A2F2 | cdcB A2F2 |
V:3 name="Voice 3"
cdcB A2F2 | cdcB A2F2 | F2C2 F4 | F2C2 F4 | F2G2 A2F2 | F2G2 A2F2 | A2B2 c4 | A2B2 c4 |
V:4 name="Voice 4"
A2B2 c4 | A2B2 c4 | cdcB A2F2 | cdcB A2F2 | F2C2 F4 | F2C2 F4 | F2G2 A2F2 | F2G2 A2F2 |`,
  },
  {
    id: 'bach-prelude',
    short: 'J. S. Bach',
    title: 'Prelude in C major, BWV 846',
    composer: 'Johann Sebastian Bach (1722)',
    note: 'Bars 1–8 of the first prelude of the Well-Tempered Clavier. Each bar plays its figure twice, so two planets half a bar apart share one set of strings.',
    abc: `X:1
T:Prelude in C major, BWV 846
C:J. S. Bach
M:4/4
L:1/16
Q:1/4=64
K:C
V:1 name="Keyboard"
CEGc eGce CEGc eGce | CDAd fAdf CDAd fAdf | B,DGd fGdf B,DGd fGdf | CEGc eGce CEGc eGce |
CEAe aAea CEAe aAea | CD^FA d^FAd CD^FA d^FAd | B,DGd gGdg B,DGd gGdg | B,CEG cEGc B,CEG cEGc |`,
  },
  {
    id: 'fur-elise',
    short: 'Beethoven',
    title: 'Für Elise',
    composer: 'Ludwig van Beethoven (1810)',
    note: 'The opening theme, bars 1–8 with the upbeat. Its two four-bar phrases share most of their strings.',
    abc: `X:1
T:Für Elise
C:L. van Beethoven
M:3/8
L:1/16
Q:3/8=42
K:Am
V:1 name="Right hand"
e^d | e^deBdc | A2 zCEA | B2 zE^GB | c2 zEe^d | e^deBdc | A2 zCEA | B2 zEcB | A2 z2 |]
V:2 name="Left hand"
z2 | z6 | A,,E,A, z3 | E,,E,^G, z3 | A,,E,A, z3 | z6 | A,,E,A, z3 | E,,E,^G, z3 | A,,E,A, z |]`,
  },
  {
    id: 'gymnopedie',
    short: 'Satie',
    title: 'Gymnopédie No. 1',
    composer: 'Erik Satie (1888)',
    note: 'The first melodic phrase over the alternating G major seventh and D major seventh chords. The accompaniment repeats every two bars, so it needs only eight strings.',
    abc: `X:1
T:Gymnopédie No. 1
C:Erik Satie
M:3/4
L:1/4
Q:1/4=72
K:D
V:1 name="Melody"
z f a | g f c | B c d | A3 | F3 | z3 | z3 | z3 |
V:2 name="Accompaniment"
G,, [B,DF]2 | D,, [A,CF]2 | G,, [B,DF]2 | D,, [A,CF]2 | G,, [B,DF]2 | D,, [A,CF]2 | G,, [B,DF]2 | D,, [A,CF]2 |`,
  },
  {
    id: 'greensleeves',
    short: 'traditional',
    title: 'Greensleeves',
    composer: 'Traditional English (16th century); bass arr.',
    note: 'The traditional melody in its common folk form, with a plain bass on the dotted crotchets.',
    abc: `X:1
T:Greensleeves
C:Traditional
M:6/8
L:1/8
Q:3/8=50
K:Am
V:1 name="Melody"
A | c2d e>fe | d2B G>AB | c2A A>^GA | B2^G E2A | c2d e>fe | d2B G>AB | c>BA ^G>^F^G | A3 A2 ||
g | g3 g>^fe | d2B G>AB | c2A A>^GA | B2^G E3 | g3 g>^fe | d2B G>AB | c>BA ^G>^F^G | A3 A2 |]
V:2 name="Bass (arr.)"
z | A,,3 E,3 | G,,3 D,3 | A,,3 E,3 | E,,3 B,,3 | A,,3 E,3 | G,,3 D,3 | A,,3 E,,3 | A,,3 A,,2 ||
z | C,3 G,3 | G,,3 D,3 | A,,3 E,3 | E,,3 B,,3 | C,3 G,3 | G,,3 D,3 | A,,3 E,,3 | A,,3 A,,2 |]`,
  },
  {
    id: 'minuet',
    short: 'Petzold',
    title: 'Minuet in G',
    composer: 'Christian Petzold, from the Notebook for Anna Magdalena Bach (1725); bass arr.',
    note: 'The first strain played twice with its two endings, over a quiet bass in dotted minims.',
    abc: `X:1
T:Minuet in G
C:Christian Petzold
M:3/4
L:1/8
Q:1/4=112
K:G
V:1 name="Melody"
d2 GABc | d2 G2 G2 | e2 cdef | g2 G2 G2 | c2 dcBA | B2 cBAG | F2 GABG | A6 |
d2 GABc | d2 G2 G2 | e2 cdef | g2 G2 G2 | c2 dcBA | B2 cBAG | A2 BAGF | G6 |]
V:2 name="Bass (arr.)"
G,6 | B,,6 | C,6 | B,,6 | A,,6 | G,,6 | D,6 | D,,6 |
G,6 | B,,6 | C,6 | B,,6 | A,,6 | G,,6 | D,6 | G,,6 |]`,
  },
  {
    id: 'twinkle',
    short: 'traditional',
    title: 'Twinkle, Twinkle, Little Star',
    composer: 'Traditional French melody (“Ah! vous dirai-je, maman”, 1761); bass arr.',
    note: 'The nursery tune with a two-part bass. The opening and closing phrases share their strings.',
    abc: `X:1
T:Twinkle, Twinkle, Little Star
C:Traditional
M:4/4
L:1/4
Q:1/4=100
K:C
V:1 name="Melody"
C C G G | A A G2 | F F E E | D D C2 | G G F F | E E D2 | G G F F | E E D2 | C C G G | A A G2 | F F E E | D D C2 |]
V:2 name="Bass (arr.)"
C,2 E,2 | F,2 E,2 | D,2 C,2 | G,,2 C,2 | E,2 D,2 | C,2 G,,2 | E,2 D,2 | C,2 G,,2 | C,2 E,2 | F,2 E,2 | D,2 C,2 | G,,2 C,2 |]`,
  },

  // ------------------------------------------------------------ Christmas
  {
    id: 'jingle-bells',
    group: 'christmas',
    short: 'Pierpont',
    title: 'Jingle Bells',
    composer: 'James Lord Pierpont (1857), chorus as now sung; accompaniment arr.',
    note: 'The chorus, with an oom-pah accompaniment: the bass on the first and third beats, the chords on the second and fourth.',
    abc: `X:1
T:Jingle Bells
C:James Lord Pierpont
M:4/4
L:1/8
Q:1/4=168
K:G
V:1 name="Melody"
B2B2 B4 | B2B2 B4 | B2d2 G3A | B8 | c2c2 c3c | c2B2 B2BB | B2A2 A2B2 | A4 d4 |
B2B2 B4 | B2B2 B4 | B2d2 G3A | B8 | c2c2 c3c | c2B2 B2BB | d2d2 c2A2 | G8 |]
V:2 name="Chords (arr.)"
z2[B,D]2 z2[B,D]2 | z2[B,D]2 z2[B,D]2 | z2[B,D]2 z2[B,D]2 | z2[B,D]2 z2[B,D]2 | z2[CE]2 z2[CE]2 | z2[B,D]2 z2[B,D]2 | z2[G,^C]2 z2[G,^C]2 | z2[^F,C]2 z2[^F,C]2 |
z2[B,D]2 z2[B,D]2 | z2[B,D]2 z2[B,D]2 | z2[B,D]2 z2[B,D]2 | z2[B,D]2 z2[B,D]2 | z2[CE]2 z2[CE]2 | z2[B,D]2 z2[B,D]2 | z2[^F,C]2 z2[^F,C]2 | z2[B,D]2 z2[B,D]2 |]
V:3 name="Bass (arr.)"
G,,2z2 D,2z2 | G,,2z2 D,2z2 | G,,2z2 D,2z2 | G,,2z2 D,2z2 | C,2z2 G,,2z2 | G,,2z2 D,2z2 | A,,2z2 E,2z2 | D,2z2 A,,2z2 |
G,,2z2 D,2z2 | G,,2z2 D,2z2 | G,,2z2 D,2z2 | G,,2z2 D,2z2 | C,2z2 G,,2z2 | G,,2z2 D,2z2 | D,2z2 A,,2z2 | G,,2z2 D,2z2 |]`,
  },
  {
    id: 'deck-the-halls',
    group: 'christmas',
    short: 'Welsh traditional',
    title: 'Deck the Halls',
    composer: 'Welsh traditional (“Nos Galan”); bass arr.',
    note: 'The whole carol, fa-la-las included, over a broken-chord bass in crotchets.',
    abc: `X:1
T:Deck the Halls
C:Welsh traditional
M:4/4
L:1/8
Q:1/4=138
K:C
V:1 name="Melody"
g3f e2d2 | c2d2 e2c2 | defd e3d | c2B2 c4 | g3f e2d2 | c2d2 e2c2 | defd e3d | c2B2 c4 |
d3e f2d2 | e3f g2d2 | e^fg2 abc'2 | b2a2 g4 | g3f e2d2 | c2d2 e2c2 | aaaa g3f | e2d2 c4 |]
V:2 name="Bass (arr.)"
C,2G,2 E2G,2 | A,,2E,2 C2E,2 | G,,2F,2 C,2G,2 | G,,2D,2 C,4 | C,2G,2 E2G,2 | A,,2E,2 C2E,2 | G,,2F,2 C,2G,2 | G,,2D,2 C,4 |
G,,2D,2 F,2D,2 | C,2G,2 G,,2D,2 | C,2G,2 A,,2E,2 | D,2^F,2 G,,4 | C,2G,2 E2G,2 | A,,2E,2 C2E,2 | F,,2C,2 C,2G,2 | G,,2D,2 C,4 |]`,
  },
  {
    id: 'we-wish-you',
    group: 'christmas',
    short: 'English traditional',
    title: 'We Wish You a Merry Christmas',
    composer: 'English West Country traditional; accompaniment arr.',
    note: 'Verse and refrain as a waltz: one bass note on the downbeat and a two-note chord on the second and third beats.',
    abc: `X:1
T:We Wish You a Merry Christmas
C:English traditional
M:3/4
L:1/8
Q:1/4=168
K:G
V:1 name="Melody"
D2 | G2GA GF | E2E2E2 | A2AB AG | F2D2D2 | B2Bc BA | G2E2 DD | E2A2F2 | G4 D2 |
G2G2G2 | F4F2 | G2F2E2 | D4A2 | B2A2G2 | d2D2 DD | E2A2F2 | G4 |]
V:2 name="Chords (arr.)"
z2 | z2[B,D]2[B,D]2 | z2[CE]2[CE]2 | z2[G,^C]2[G,^C]2 | z2[^F,A,]2[^F,A,]2 | z2[^D,A,]2[^D,A,]2 | z2[G,B,]2[G,B,]2 | z2[^F,C]2[^F,C]2 | z2[B,D]2[B,D]2 |
z2[B,D]2[B,D]2 | z2[^F,A,]2[^F,A,]2 | z2[G,^C]2[G,^C]2 | z2[^F,A,]2[^F,A,]2 | z2[B,D]2[B,D]2 | z2[^F,A,]2[^F,A,]2 | z2[^F,C]2[^F,C]2 | z2[B,D]2 |]
V:3 name="Bass (arr.)"
z2 | G,,6 | C,6 | A,,6 | D,6 | B,,6 | E,6 | C,2D,4 | G,,6 |
G,,6 | D,6 | A,,6 | D,6 | G,,6 | D,6 | C,2D,4 | G,,4 |]`,
  },
  {
    id: 'ding-dong',
    group: 'christmas',
    short: 'Arbeau',
    title: 'Ding Dong! Merrily on High',
    composer: 'Thoinot Arbeau, “Branle de l’Official” (1589); bass and bells arr.',
    note: 'Verse twice, then the long Gloria. Where the tune holds a note, a bell part rings “rounds”: the scale from the treble bell down to the tenor, as change ringers start a peal.',
    abc: `X:1
T:Ding Dong! Merrily on High
C:Thoinot Arbeau
M:4/4
L:1/8
Q:1/4=132
K:Bb
V:1 name="Melody"
B2B2 cBAG | F6F2 | G2B2 B2A2 | B4B4 | B2B2 cBAG | F6F2 | G2B2 B2A2 | B4B4 |
f3e defd | e3d cdec | d3c BcdB | c3B ABcA | B3A GABG | A3G F2F2 | G2B2 B2A2 | B4B4 |]
V:2 name="Bells (arr.)"
z8 | fedc BAGF | z8 | bagf edcB | z8 | fedc BAGF | z8 | bagf edcB |
z8 | z8 | z8 | z8 | z8 | z8 | z8 | bagf edcB |]
V:3 name="Bass (arr.)"
B,,2F,2 C,2G,2 | F,,2C,2 F,2C,2 | E,2B,2 F,2A,2 | B,,2F,2 B,4 | B,,2F,2 C,2G,2 | F,,2C,2 F,2C,2 | E,2B,2 F,2A,2 | B,,2F,2 B,4 |
B,,2D,2 F,2D,2 | C,2E,2 G,2E,2 | F,2C,2 G,2D,2 | A,,2C,2 F,2C,2 | G,,2D,2 E,2B,2 | F,2C2 A,2F,2 | E,2G,2 F,2A,2 | B,,2F,2 B,4 |]`,
  },
  {
    id: 'shchedryk',
    group: 'christmas',
    short: 'Leontovych',
    title: 'Shchedryk (Carol of the Bells)',
    composer: 'Mykola Leontovych (1916)',
    note: 'The repeated section of Leontovych’s four-part setting, note for note. The four-note ostinato never stops: it passes from the sopranos to the altos, the basses and the tenors and back, while the altos fall in long notes and the lower voices enter one by one.',
    abc: `X:1
T:Shchedryk
C:Mykola Leontovych
M:3/4
L:1/8
Q:3/4=60
K:Gm
V:1 name="Soprano"
B2AB G2 | B2AB G2 | B2AB G2 | B2AB G2 | B2AB G2 | B2AB G2 | B2AB G2 | B2AB G2 | B2AB G2 | B2AB G2 | B2AB G2 | B2AB G2 | B2AB G2 | B2AB G2 | B2AB G2 |
d2cd B2 | d2cd B2 | d2cd B2 | d2cd B2 | g2gg fe | d2dd cB | c2cc dc | G2GG G2 | D=E^FG AB | cd c2 B2 | D=E^FG AB | cd c2 B2 |
B2AB G2 | B2AB G2 | B2AB G2 | B2AB G2 | B2AB G2 |]
V:2 name="Alto"
z6 | z6 | z6 | G6 | F6 | E6 | D6 | G6 | F6 | E6 | D6 | G2GG G2 | G2GG G2 | G2GG G2 | G2GG G2 |
B2AB G2 | B2AB G2 | B2AB G2 | B2AB G2 | G2GG G2 | G2GG G2 | G2GG G2 | G2GG G2 | D6 | =E2^F2G2 | D6 | =E2^F2G2 |
D6 | C6 | F6 | E6 | D4 z2 |]
V:3 name="Tenor"
z6 | z6 | z6 | z6 | z6 | z6 | z6 | E6 | B,6 | C6 | G,6 | C2CC C2 | D2DD D2 | E2EE E2 | D2DD D2 |
D6 | =E6 | F2E2D2 | GF E2D2 | D2EE DC | D2DD D2 | E2EE FE | D2DD D2 | B,2A,B, G,2 | B,2A,B, G,2 | B,2A,B, G,2 | B,2A,B, G,2 |
G,6- | G,6- | G,6- | G,6- | G,4 z2 |]
V:4 name="Bass"
z6 | z6 | z6 | z6 | z6 | z6 | z6 | z6 | z6 | z6 | z6 | E,2E,E, E,2 | G,2G,G, G,2 | C2CC C2 | G,2G,G, G,2 |
G,2G,G, G,2 | G,2G,G, G,2 | G,2G,G, G,2 | G,2G,G, G,2 | B,2A,B, G,2 | B,2A,B, G,2 | B,2A,B, G,2 | B,2A,B, G,2 | D,6 | D,6 | D,6- | D,4 E,2 |
F,6 | E,6 | D,6 | C,6 | G,,4 z2 |]`,
  },
  {
    id: 'joy-to-the-world',
    group: 'christmas',
    short: 'Antioch',
    title: 'Joy to the World',
    composer: 'Tune “Antioch”, Lowell Mason (1839), attributed to Handel; bass arr.',
    note: 'The hymn tune whose first line is a falling D major scale, over a bass in crotchets.',
    abc: `X:1
T:Joy to the World
C:Lowell Mason
M:2/4
L:1/8
Q:1/4=104
K:D
V:1 name="Melody"
d2 c>B | A3G | F2E2 | D3A | B3B | c3c | d3d | dcBA | A>GFd | dcBA | A>GFF | FFF F/G/ | A3 G/F/ | EEE E/F/ | G3 F/E/ | D d2 B | A>GFG | F2E2 | D4 |]
V:2 name="Bass (arr.)"
D,2A,2 | F,2D,2 | D,2A,,2 | D,4 | G,,2D,2 | A,,2E,2 | D,2A,2 | F,2D,2 | D,2A,,2 | F,2D,2 | D,2A,,2 | D,2F,2 | A,,2C,2 | A,,2E,2 | A,,2G,2 | D,2G,,2 | A,,2A,2 | A,,4 | D,4 |]`,
  },
];
