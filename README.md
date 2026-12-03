# TIAMAT 

TIAMAT is a music programming language for the Atari 2600. 

Here is a basic musical scale in TIAMAT:

```
[c3 d3 e3 f3 g3 a3 b3 c4]
```

Here is a simple drum pattern consisting of a bass drum followed with alternating snare and hi hat

```
[bd <sn hh>]
```

See [settings.md](settings.md) for volume, pitch bend and other settings.

# 

# POC 

The current REPL does not allow full editing of the program

# TIAMAT Notation





note                nx / nnx
0xxxxxxx          - play sound 
pattern ref         
01111111 xxxxxxxx - pattern ref (symtab)




# TIAMAT 1 byte codes

## Events 0-127
      0: rest (no sound)
   1-84: C1-B7
 85-127: Aharmonics

## Codes
   
   1000xxxx xxxxxxxx SKIP  (x)
     if X > PC, PC = X
     else PC = PC + 1

   1001xxxx xxxxxxxx GATE0 (x)
     M[PC] = M[PC] - $10 ; GATE0 -> SKIP
     if X > PC M[X] = M[X] + $20 ; SKIP -> GATE0
     if X < PC M[X] = M[X] + $10 ; SKIP -> GATE1
     PC = PC + 1
   
   1010xxxx xxxxxxxx GATE1 (x)
     M[PC] = M[PC] - $10 ; GATE1 -> GATE0
     PC = X
   
   1011xxxx xxxxxxxx BCNE  (x)
     if counter != 0, PC = X

   11000000
     RESERVED (CYCLE-0)
   
   11000001
     RESERVED (CYCLE-1)

   11xxxxxx          CYCLE (x)
     pha SPEED
     pha COUNTER
     SPEED = SPEED = SPEED / X
     COUNTER = X

   BUGBUG - WHAT IF COUNTER = 0  [<<c3 g3> <e3 b3>> <<d3 a3> <f3 c4>>]
   BUGBUG - WHAT IF X = 1 [[<<c3>>]]


# operators


< a0 ... >

CHOOSE(N) MATCH(0,N)


< HH SN >

     0        1   2       3  4 
OPEN(a) BNE(3)   HH  BNE(5) SN 

0: OPEN(a) -> COUNTER = a++ % len
1: COND(x) -> dec COUNTER; bne -> skip x


# 7800 

```
 1 2 3   c d e   [ ? ]   V  S T
 4 5 6   f g a   < @ >   .
 7 8 9   b ~ #   ! * /
 +-0 *   +-~ *   , | *  
```

# proposed operators

```
 [+# [...]
 <+# <...> 
 fx frequency 0 ... 32
 tiatonic ## tiatonic 0 ... 65536
 tiuna ## tiuna tone  0 ... 65536
 tiatracker
 slocum
 variable (makes slider)
 lead note 0 ... 64?
 standard noises
 rest
 repeat 
 waveforms
 
[
    bd 
    <
        sd rim*<1 2>
    >,hh*4] 
    bd
    sd
    bd
    rim * 2
    hh * 8
 


 notes
 
 tbd[]
    '~': 14,
    '*': 12,
    '/': 12,
    '%': 12,
    '+': 11,
    '-': 11,
    '<<': 10,
    '>>': 10,
    '&': 7,
    '^': 7,
    '|': 7,

 a b c d e f g + -

```

https://7800.8bitdev.org/index.php/Atari_2600_VCS_Sound_Frequency_and_Waveform_Guide

Pitch   NTSC    Note    Freq    Cent    PAL     Note    Freq    Cent
-----   ----    ----    ----    ----    ---     ----    ----    ----
 0     15720    silent                 15600    silent
 1      7860     h8     7902.1   -9     7800     h8     7902.1   -23
 2      5240     e8     5274     -11    5200     e8     5274     -25
 3      3930     h7     3951.1   -10    3900     h7     3951.1   -23
 4      3144     g7     3136     +4     3120     g7     3136     -9
 5      2620     e7     2637     -11    2600     e7     2637     -25
 6      2245.7   c#7    2217.5   +21    2228.6   c#7    2217.5   +8
 7      1965     h6     1975.5   -9     1950     h6     1975.5   -23
 8      1746.7   a6     1760     -13    1733.3   a6     1760     -27
 9      1572     g6     1568     +4     1560     g6     1568     -9
10      1429.1   f6     1396.9   +39    1418.2   f6     1396.9   +25
11      1310     e6     1318.5   -11    1300     e6     1318.5   -25
12      1209.2   d6     1174.7   +49    1200     d6     1174.7   +36
13      1122.9   c#6    1108.7   +22    1114.3   c#6    1108.7   +8
14      1048     c6     1046.5   +2     1040     c6     1046.5   -11
15       982.5   h5      987.8   -10     975     h5      987.8   -23
16       924.7   a#5     932.3   -15     917.6   a#5     932.3   -28
17       873.3   a5      880     -14     866.7   a5      880     -27
18       827.4   g#5     830.6   -7      821.1   g#5     830.6   -20
19       786     g5      784     +4      780     g5      784     -9
20       748.6   f#5     740     +20     742.9   f#5     740     +7
21       714.5   f5      698.5   +39    709.1    f5      698.5   +26
22       683.5   f5      698.5   -38     678.3   e5      659.5   +48
23       655     e5      659.3   -12     650     e5      659.3   -25
24       628.8   d#5     622.3   +18     624     d#5     622.3   +5
25       604.6   d5      587.3   +49     600     d5      587.3   +36
26       582.2   d5      587.3   -16     577.8   d5      587.3   -29
27       561.4   c#5     554.4   +21     557.1   c#5     554.4   +8
28       542.1   c#5     554.4   -40     537.9   c5      523.3   +47
29       524     c5      523.3   +2      520     c5      523.3   -11
30       507.1   h4      493.9   +45     503.2   h4      493.9   +32
31       491.3   h4      493.9   -9      487.5   h4      493.9   -23

Pitch   NTSC    Note    Freq    Cent    PAL     Note    Freq    Cent
-----   ----    ----    ----    ----    ---     ----    ----    ----
 0      5240     e8     5274     -11    5200     e8     5274     -25
 1      2620     e7     2637     -11    2600     e7     2637     -25
 2      1746.6   a6     1760     -14    1733.3   a6     1760     -27
 3      1310     e6     1318.5   -11    1300     e6     1318.5   -25
 4      1048     c6     1046.5   +2     1040     c6     1046.5   -11
 5       873.3   a5      880     -14    866.7    a5      880     -27
 6       748.6   f#5     740     +20    742.9    f#5     740     +7
 7       655     e5      659.3   -12    650      e5      659.3   -25
 8       582.2   d5      587.3   -16    577.8    d5      587.3   -29
 9       524     c5      523.3   +2     520      c5      523.3   -11
10       476.4   a#4     466.2   +39    472.7    a#4     466.2   +23
11       436.7   a4      440     -13    433.3    a4      440     -27
12       403.1   g4      392     +48    400      g4      392     +34
13       374.3   f#4     370     +20    371.4    f#4     370     +6
14       349.3   f4      349.2   0      346.7    f4      349.2   -13
15       327.5   e4      329.6   -11    325      e4      329.6   -25
16       308.2   d#4     311.1   -17    305.9    d#4     311.1   -30
17       291.1   d4      293.7   -16    288.9    d4      293.7   -29
18       275.8   c#4     277.2   -9     273.7    c#4     277.2   -22
19       262     c4      261.6   +3     260      c4      261.6   -11
20       249.5   h3      246.9   +18    247.6    h3      246.9   +5
21       238.2   a#3     233.1   +37    236.4    a#3     233.1   +24
22       227.8   a#3     233.1   -40    226.1    a3      220     +47
23       218.3   a3      220     -14    216.7    a3      220     -27
24       209.6   g#3     207.7   +15    208      g#3     207.7   +2
25       201.5   g3      196     +47    200      g3      196     +34
26       194.1   g3      196     -17    192.6    g3      196     -31
27       187.1   f#3     185     +19    185.7    f#3     185     +6
28       180.7   f#3     185     -41    179.3    f3      174.6   +45
29       174.7   f3      174.6   +1     173.3    f3      174.6   -13
30       169     e3      164.8   +43    167.7    e3      164.8   +30
31       163.8   e3      164.8   -11    162.5    e3      164.8   -25

# analysis

notes

bd = bass drum
sd = snare drum
rim = rimshot
hh = hihat
oh = open hihat
lt = low tom
mt = middle tom
ht = high tom
rd = ride cymbal
cr = crash cymbal
a1-6
b1-6
c1-6
d1-6
e1-6
f1-6
g1-6

mini-notation

Korobeiniki
note(`<
[e5 [b4 c5] d5 [c5 b4]]
[a4 [a4 c5] e5 [d5 c5]]
[b4 [~ c5] d5 e5]
[c5 a4 a4 ~]
[[~ d5] [~ f5] a5 [g5 f5]]
[e5 [~ c5] e5 [d5 c5]]
[b4 [b4 c5] d5 e5]
[c5 a4 a4 ~]>

,
[[e2 e3]*4]
[[a2 a3]*4]
[[g#2 g#3]*2 [e2 e3]*2]
[a2 a3 a2 a3 a2 a3 b1 c2]
[[d2 d3]*4]
[[c2 c3]*4]
[[b1 b2]*2 [e2 e3]*2]
[[a1 a2]*4]
>`)

[<e5 a4> [<b4 a4> c5] <d5 e5> [c5 b4]]
[a4 [a4 c5] e5 [d5 c5]]


s(`<
[bd sd bd rim, hh*8] 
[bd sd bd rim*2, hh*8]
>`)

vs

s('bd <sd rim*<1 2>>,hh*4')

mondo notation


$ note (c2 # euclid <3 6 3> <8 16>) # *2 
# s "sine" # add (note [0 <12 24>]*2)
# dec(sine # range .2 2) 
# room .5
# lpf (sine/3 # range 120 400)
# lpenv (rand # range .5 4)
# lpq (perlin # range 5 12 # * 2)
# dist 1 # fm 4 # fmh 5.01 # fmdecay <.1 .2>
# postgain .6 # delay .1 # clip 5

$ s [bd bd bd bd] # bank tr909 # clip .5

# ply <1 [1 [2 4]]>

$ s oh*4 # press # bank tr909 # speed.8

# dec (<.02 .05>*2 # add (saw/8 # range 0 1))


38
86
134
182
228
14
62
110
158
204
252

48 