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
];
