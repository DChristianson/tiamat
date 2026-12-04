#include <stdbool.h>
#include <string.h>

#include "vcsLib.h"
#include "tiamat.h"
#include "repl.h"
#include "audio_driver.h"

#define STR_HELPER(x) #x
#define STR(x) STR_HELPER(x)

#define TEXT_HEIGHT        12     // 12 lines tall
#define ROW_LENGTH         36     // 36 characters per row
#define NUM_OF_ROWS        14     // 14 rows


//74 cycle HMxx
#define LEFT74_15            0x70
#define LEFT74_14            0x60
#define LEFT74_13            0x50
#define LEFT74_12            0x40
#define LEFT74_11            0x30
#define LEFT74_10            0x20
#define LEFT74_9             0x10
#define LEFT74_8             0x00
#define LEFT74_7             0xF0
#define LEFT74_6             0xE0
#define LEFT74_5             0xD0
#define LEFT74_4             0xC0
#define LEFT74_3             0xB0
#define LEFT74_2             0xA0
#define LEFT74_1             0x90
#define NO_MO_74             0x80

//HMxx
#define LEFT_7               0x70
#define LEFT_6               0x60
#define LEFT_5               0x50
#define LEFT_4               0x40
#define LEFT_3               0x30
#define LEFT_2               0x20
#define LEFT_1               0x10
#define NO_MOTION            0x00
#define RIGHT_1              0xF0
#define RIGHT_2              0xE0
#define RIGHT_3              0xD0
#define RIGHT_4              0xC0
#define RIGHT_5              0xB0
#define RIGHT_6              0xA0
#define RIGHT_7              0x90
#define RIGHT_8              0x80

// NUSIZx
#define ONE_COPY             0x00
#define TWO_COPIES_CLOSE     0x01
#define TWO_COPIES_MED       0x02
#define THREE_COPIES_CLOSE   0x03
#define TWO_COPIES_WIDE      0x04
#define DOUBLE_SIZE          0x05
#define THREE_COPIES_MED     0x06
#define QUAD_SIZE            0x07

// CTRLPF bits
#define PF_REFLECT           0x01
#define PF_SCORE             0x02
#define PF_PRIORITY          0x04
#define BALL_8_CLKS          0x30
#define BALL_4_CLKS          0x20
#define BALL_2_CLKS          0x10
#define BALL_1_CLK           0x00


#define NTSC 1
#define PAL 0
#define PAL60 0

#define FREE_CYCLES_AT_KERNEL_END 0
#define EVEN_ROWS_1_4             1
#define ODD_ROWS_1_4              4
#define P1_POSITION              64
#define M0_POS                  143
#define BORDER_SHAPE           0x30
#define USE_ENAM0                 0
#define USE_ENAM1                 1
#define FREE_CYCLES               0
#define SET_SP                    1

#define COL_BORDER          0x00
#define COL_BACKGROUND      0x00
#define TEXT_COLOR_0        0x0E
#define TEXT_COLOR_1        0x0E

//---------------------------------
//   Font Graphics
//---------------------------------
uint8_t gfxArray[108][TEXT_HEIGHT] = {
                                                                  // Regular Character Graphics
  { 0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00 },    //  32 space
  { 0x02,0x02,0x02,0x02,0x02,0x02,0x00,0x00,0x02,0x02,0x00,0x00 },    //  33 !
  { 0x05,0x05,0x05,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00 },    //  34 "
  { 0x01,0x01,0x05,0x07,0x07,0x05,0x05,0x07,0x07,0x05,0x04,0x04 },    //  35 #
  { 0x02,0x02,0x07,0x05,0x04,0x06,0x03,0x01,0x05,0x07,0x02,0x02 },    //  36 $
  { 0x00,0x05,0x05,0x01,0x02,0x02,0x02,0x04,0x05,0x05,0x00,0x00 },    //  37 %
  { 0x02,0x07,0x05,0x03,0x02,0x06,0x05,0x05,0x05,0x07,0x03,0x01 },    //  38 &
  { 0x02,0x02,0x02,0x02,0x02,0x00,0x00,0x00,0x00,0x00,0x00,0x00 },    //  39 '
  { 0x01,0x03,0x02,0x06,0x04,0x04,0x04,0x04,0x06,0x02,0x03,0x01 },    //  40 (
  { 0x04,0x06,0x02,0x03,0x01,0x01,0x01,0x01,0x03,0x02,0x06,0x04 },    //  41 )
  { 0x00,0x00,0x05,0x05,0x02,0x07,0x07,0x02,0x05,0x05,0x00,0x00 },    //  42 *
  { 0x00,0x00,0x02,0x02,0x02,0x07,0x07,0x02,0x02,0x02,0x00,0x00 },    //  43 +
  { 0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x02,0x02,0x02,0x04,0x04 },    //  44 ,
  { 0x00,0x00,0x00,0x00,0x00,0x07,0x07,0x00,0x00,0x00,0x00,0x00 },    //  45 -
  { 0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x02,0x02,0x02,0x00,0x00 },    //  46 .
  { 0x01,0x01,0x01,0x01,0x02,0x02,0x02,0x02,0x04,0x04,0x04,0x04 },    //  47 /
  { 0x02,0x07,0x05,0x05,0x05,0x05,0x05,0x05,0x07,0x02,0x00,0x00 },    //  48 0
  { 0x02,0x06,0x06,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x00,0x00 },    //  49 1
  { 0x06,0x07,0x01,0x01,0x01,0x03,0x06,0x04,0x07,0x07,0x00,0x00 },    //  50 2
  { 0x07,0x07,0x01,0x01,0x02,0x03,0x01,0x01,0x07,0x06,0x00,0x00 },    //  51 3
  { 0x01,0x05,0x05,0x05,0x05,0x07,0x07,0x01,0x01,0x01,0x00,0x00 },    //  52 4
  { 0x07,0x07,0x04,0x06,0x07,0x01,0x01,0x01,0x07,0x06,0x00,0x00 },    //  53 5
  { 0x03,0x07,0x04,0x06,0x07,0x05,0x05,0x05,0x07,0x02,0x00,0x00 },    //  54 6
  { 0x07,0x07,0x01,0x01,0x01,0x03,0x02,0x02,0x02,0x02,0x00,0x00 },    //  55 7
  { 0x03,0x07,0x05,0x05,0x06,0x03,0x05,0x05,0x07,0x02,0x00,0x00 },    //  56 8
  { 0x02,0x07,0x05,0x05,0x05,0x07,0x03,0x01,0x07,0x06,0x00,0x00 },    //  57 9
  { 0x00,0x00,0x00,0x02,0x02,0x02,0x00,0x02,0x02,0x02,0x00,0x00 },    //  58 :
  { 0x00,0x00,0x00,0x02,0x02,0x02,0x00,0x02,0x02,0x02,0x04,0x04 },    //  59 ;
  { 0x00,0x01,0x01,0x02,0x02,0x04,0x04,0x02,0x02,0x01,0x01,0x00 },    //  60 <
  { 0x00,0x00,0x00,0x07,0x07,0x00,0x00,0x07,0x07,0x00,0x00,0x00 },    //  61 =
  { 0x00,0x04,0x04,0x02,0x02,0x01,0x01,0x02,0x02,0x04,0x04,0x00 },    //  62 >
  { 0x06,0x07,0x01,0x01,0x03,0x02,0x02,0x00,0x02,0x02,0x00,0x00 },    //  63 ?
  { 0x02,0x07,0x05,0x05,0x01,0x03,0x07,0x05,0x07,0x03,0x00,0x00 },    //  64 @
  { 0x02,0x07,0x05,0x05,0x05,0x07,0x07,0x05,0x05,0x05,0x00,0x00 },    //  65 A
  { 0x06,0x07,0x05,0x05,0x06,0x07,0x05,0x05,0x07,0x06,0x00,0x00 },    //  66 B
  { 0x03,0x07,0x04,0x04,0x04,0x04,0x04,0x04,0x07,0x03,0x00,0x00 },    //  67 C
  { 0x06,0x07,0x05,0x05,0x05,0x05,0x05,0x05,0x07,0x06,0x00,0x00 },    //  68 D
  { 0x07,0x07,0x04,0x06,0x06,0x06,0x04,0x04,0x07,0x07,0x00,0x00 },    //  69 E
  { 0x07,0x07,0x04,0x04,0x06,0x06,0x04,0x04,0x04,0x04,0x00,0x00 },    //  70 F
  { 0x03,0x07,0x04,0x04,0x04,0x05,0x05,0x05,0x07,0x03,0x00,0x00 },    //  71 G
  { 0x05,0x05,0x05,0x05,0x07,0x07,0x05,0x05,0x05,0x05,0x00,0x00 },    //  72 H
  { 0x07,0x07,0x02,0x02,0x02,0x02,0x02,0x02,0x07,0x07,0x00,0x00 },    //  73 I
  { 0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x01,0x07,0x06,0x00,0x00 },    //  74 J
  { 0x05,0x05,0x05,0x07,0x06,0x06,0x05,0x05,0x05,0x05,0x00,0x00 },    //  75 K
  { 0x04,0x04,0x04,0x04,0x04,0x04,0x04,0x04,0x07,0x07,0x00,0x00 },    //  76 L
  { 0x05,0x05,0x07,0x07,0x07,0x05,0x05,0x05,0x05,0x05,0x00,0x00 },    //  77 M
  { 0x01,0x01,0x05,0x05,0x07,0x07,0x07,0x05,0x05,0x04,0x04,0x00 },    //  78 N
  { 0x02,0x07,0x05,0x05,0x05,0x05,0x05,0x05,0x07,0x02,0x00,0x00 },    //  79 O
  { 0x06,0x07,0x05,0x05,0x05,0x07,0x06,0x04,0x04,0x04,0x00,0x00 },    //  80 P
  { 0x02,0x07,0x05,0x05,0x05,0x05,0x05,0x05,0x06,0x03,0x01,0x00 },    //  81 Q
  { 0x06,0x07,0x05,0x05,0x05,0x06,0x07,0x05,0x05,0x05,0x00,0x00 },    //  82 R
  { 0x03,0x07,0x04,0x04,0x06,0x03,0x01,0x01,0x07,0x06,0x00,0x00 },    //  83 S
  { 0x07,0x07,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x00,0x00 },    //  84 T
  { 0x05,0x05,0x05,0x05,0x05,0x05,0x05,0x05,0x07,0x02,0x00,0x00 },    //  85 U
  { 0x05,0x05,0x05,0x05,0x05,0x05,0x07,0x07,0x02,0x02,0x00,0x00 },    //  86 V
  { 0x05,0x05,0x05,0x05,0x05,0x07,0x07,0x07,0x05,0x05,0x00,0x00 },    //  87 W
  { 0x05,0x05,0x05,0x07,0x02,0x02,0x07,0x05,0x05,0x05,0x00,0x00 },    //  88 X
  { 0x05,0x05,0x05,0x05,0x07,0x07,0x02,0x02,0x02,0x02,0x00,0x00 },    //  89 Y
  { 0x07,0x07,0x01,0x01,0x03,0x02,0x06,0x04,0x07,0x07,0x00,0x00 },    //  90 Z
  { 0x03,0x03,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x03,0x03 },    //  91 [
  { 0x04,0x04,0x04,0x04,0x02,0x02,0x02,0x02,0x01,0x01,0x01,0x01 },    //  92    backslash
  { 0x06,0x06,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x06,0x06 },    //  93 ]
  { 0x02,0x02,0x07,0x05,0x05,0x00,0x00,0x00,0x00,0x00,0x00,0x00 },    //  94 ^  caret
  { 0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x07,0x07 },    //  95 _  underscore
  { 0x04,0x04,0x06,0x02,0x02,0x00,0x00,0x00,0x00,0x00,0x00,0x00 },    //  96 `  grave
  { 0x00,0x00,0x02,0x03,0x01,0x03,0x07,0x05,0x07,0x03,0x00,0x00 },    //  97 a
  { 0x04,0x04,0x06,0x07,0x05,0x05,0x05,0x05,0x07,0x06,0x00,0x00 },    //  98 b
  { 0x00,0x00,0x03,0x07,0x04,0x04,0x04,0x04,0x07,0x03,0x00,0x00 },    //  99 c
  { 0x01,0x01,0x03,0x07,0x05,0x05,0x05,0x05,0x07,0x03,0x00,0x00 },    // 100 d
  { 0x00,0x00,0x02,0x07,0x05,0x07,0x06,0x04,0x07,0x03,0x00,0x00 },    // 101 e
  { 0x01,0x03,0x02,0x02,0x07,0x07,0x02,0x02,0x02,0x02,0x00,0x00 },    // 102 f
  { 0x00,0x00,0x03,0x07,0x05,0x05,0x05,0x07,0x03,0x01,0x07,0x06 },    // 103 g
  { 0x04,0x04,0x06,0x07,0x05,0x05,0x05,0x05,0x05,0x05,0x00,0x00 },    // 104 h
  { 0x02,0x02,0x00,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x00,0x00 },    // 105 i
  { 0x02,0x02,0x00,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x06,0x04 },    // 106 j
  { 0x04,0x04,0x05,0x05,0x07,0x06,0x07,0x05,0x05,0x05,0x00,0x00 },    // 107 k
  { 0x06,0x06,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x00,0x00 },    // 108 l
  { 0x00,0x00,0x05,0x07,0x07,0x07,0x05,0x05,0x05,0x05,0x00,0x00 },    // 109 m
  { 0x00,0x00,0x06,0x07,0x05,0x05,0x05,0x05,0x05,0x05,0x00,0x00 },    // 110 n
  { 0x00,0x00,0x02,0x07,0x05,0x05,0x05,0x05,0x07,0x02,0x00,0x00 },    // 111 o
  { 0x00,0x00,0x06,0x07,0x05,0x05,0x05,0x05,0x07,0x06,0x04,0x04 },    // 112 p
  { 0x00,0x00,0x03,0x07,0x05,0x05,0x05,0x05,0x07,0x03,0x01,0x01 },    // 113 q
  { 0x00,0x00,0x05,0x07,0x06,0x04,0x04,0x04,0x04,0x04,0x00,0x00 },    // 114 r
  { 0x00,0x00,0x03,0x07,0x04,0x06,0x03,0x01,0x07,0x06,0x00,0x00 },    // 115 s
  { 0x02,0x02,0x07,0x07,0x02,0x02,0x02,0x02,0x03,0x01,0x00,0x00 },    // 116 t
  { 0x00,0x00,0x05,0x05,0x05,0x05,0x05,0x05,0x07,0x03,0x00,0x00 },    // 117 u
  { 0x00,0x00,0x05,0x05,0x05,0x05,0x05,0x07,0x02,0x02,0x00,0x00 },    // 118 v
  { 0x00,0x00,0x05,0x05,0x05,0x05,0x07,0x07,0x07,0x05,0x00,0x00 },    // 119 w
  { 0x00,0x00,0x05,0x05,0x07,0x02,0x02,0x07,0x05,0x05,0x00,0x00 },    // 120 x
  { 0x00,0x00,0x05,0x05,0x05,0x05,0x05,0x07,0x03,0x01,0x07,0x06 },    // 121 y
  { 0x00,0x00,0x07,0x07,0x01,0x02,0x02,0x04,0x07,0x07,0x00,0x00 },    // 122 z
  { 0x01,0x03,0x02,0x02,0x02,0x04,0x04,0x02,0x02,0x02,0x03,0x01 },    // 123 {
  { 0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x02,0x02 },    // 124 |
  { 0x04,0x06,0x02,0x02,0x02,0x01,0x01,0x02,0x02,0x02,0x06,0x04 },    // 125 }
  { 0x00,0x00,0x00,0x00,0x01,0x07,0x07,0x04,0x00,0x00,0x00,0x00 },    // 126 ~
  { 0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00,0x00 }     // 127 Delete
};

uint8_t videoRAM[(NUM_OF_ROWS * TEXT_HEIGHT * 20 ) + 20] __attribute__((aligned(4))) = { [0 ... ((NUM_OF_ROWS * TEXT_HEIGHT * 20 ) + 19)] = 0x00 };
uint8_t progRAM0[MAX_PROGRAM_SIZE];
uint8_t progRAM1[MAX_PROGRAM_SIZE];
uint8_t active_key = '\0';

static uint16_t rng_state = 0x9e37u;
static uint8_t rng_counter = 0;

uint8_t randbyte(void) {
    uint8_t mix = (uint8_t)(active_key ^ videoRAM[0] ^ rng_counter++);
    rng_state ^= (uint16_t)mix;
    if (rng_state == 0) {
        rng_state = 0x5a4du;
    }

    /* 16-bit Galois LFSR with maximal-length polynomial. */
    if (rng_state & 1u) {
        rng_state = (rng_state >> 1) ^ 0xb400u;
    } else {
        rng_state >>= 1;
    }

    return (uint8_t)(rng_state & 0x00ffu);
}

uint8_t bkColorRAM[NUM_OF_ROWS * (TEXT_HEIGHT + 1 )] = { [ 0 ... ( NUM_OF_ROWS * (TEXT_HEIGHT + 1 ) - 1)] = COL_BACKGROUND };

uint8_t txtColorRAM[NUM_OF_ROWS] = {  [ 0 ... (NUM_OF_ROWS - 1) ] = TEXT_COLOR_0 };


__attribute__((optimize("O3","no-tree-loop-distribute-patterns")))
RAM_FUNC void scroll_video_ram(){
  uint32_t *dst = (uint32_t *)&videoRAM[0];
  uint32_t *src = (uint32_t *)(dst + (TEXT_HEIGHT * 20 / 4) ); // Offset one text line

  size_t words = 780; // 3120 B / 4

  while (words--) {
    *dst++ = *src++;
  }

  /* clear the freed tail */
  memset(&videoRAM[0] + (sizeof(videoRAM) - 260), 0, 240);
}

RAM_FUNC void positioningTiaElement(uint8_t i, uint8_t x){
    vcsSta3(WSYNC);
    vcsNop2n(2);
    while ( x >= 15){
        vcsNop2();
        x -= 15;
        vcsJmp3();
    }
    vcsLda2((((x - 15) ^ 7 ) << 4 ) & 0xf0);
    vcsSta3(HMP0 + i);
    vcsJmp3();
    vcsNop2n(4);
    vcsSta3(RESP0 + i);
}

RAM_FUNC void KERNEL_1_line(const uint8_t *linePointer, uint8_t flag12) {
    vcsSta3(RESP0);
    vcsSta3(HMOVE);

    if (flag12 == 0){
       	vcsJmp3();  // SLEEP(5)
        vcsNop2();
        vcsLda2(linePointer[1]); // lda #{1} -> R?L??_03_04  (index 1)
        vcsSta3(GRP0);
    } else {
        vcsLdx2(ENAM1);
        vcsTxs2();
        vcsLda2(linePointer[1]);
        // sta GRP0-ENAM1,X -> STA zp,X (opcode 0x95) where zp = GRP0 - ENAM1
        vcsSta4(GRP0);
    }

    // ldx #LEFT74_8 | {11} where {11} is next-line BIT0_ at linePointer[39]
    vcsLdx2((uint8_t)(LEFT74_8 | linePointer[39]));
    vcsLdy2(linePointer[10]); // ldy #{5} -> R?L??_21_22 (index 10)
    vcsLda2(linePointer[8]);  // lda #{4} -> R?L??_17_18 (index 8)
    vcsSta3(GRP1);
    vcsSta3(RESP0);
    vcsLda2(linePointer[3]);  // lda #{2} -> R?L??_07_08 (index 3)
    vcsSta3(GRP0);
    vcsLda2(linePointer[5]);  // lda #{3} -> R?L??_11_12 (index 5)
    vcsSta3(GRP0);
    vcsStx3(HMP1);
    vcsLda2(linePointer[13]); // lda #{7} -> R?L??_27_28 (index 13)
    vcsSta3(GRP0);
    vcsLda2(linePointer[12]); // lda #{6} -> R?L??_25_26 (index 12)
    vcsSty3(GRP1);
    vcsSta3(RESP0);
    vcsSta3(GRP1);
    vcsSta3(RESP0);
    vcsLda2(linePointer[15]); // lda #{8} -> R?L??_31_32 (index 15)
    // sta GRP0-LEFT74_8-{11},X  -> STA zp,X where base = GRP0 - LEFT74_8 - linePointer[21]
    vcsSta4(GRP0);

    vcsLda2(linePointer[17]); // lda #{9} -> R?L??_35_36 (index 17)
    vcsSta3(GRP0);
    vcsLda2(linePointer[20]); // lda #{10} -> next-line 01_02 at linePointer[20]
    vcsSta3(HMOVE);
}

RAM_FUNC void KERNEL_2_line(const uint8_t *linePointer, uint8_t use_enam, uint8_t colubk) {
    vcsSta3(RESP0);
    vcsSta3(GRP0);
    vcsStx3((uint8_t)(ENAM0 + use_enam)); // stx ENAM0+{10} -> use_enam used as small offset
    vcsLda2(linePointer[7]); // lda #{4} -> R?L??_05_06 (index 2)
    vcsSta3(GRP1);
    vcsLdy2(linePointer[2]); // ldy #{1} -> R?L??_09_10 (index 4)
#if FREE_CYCLES_AT_KERNEL_END == 1
    vcsLdx2((uint8_t)(RIGHT_8));
    vcsLda2(linePointer[18]); // lda #{9} -> R?L??_33_34 (index 16)
    vcsStx3(HMP1);
#else
    vcsLda2(colubk);
    vcsSta3(COLUBK);

    vcsLda2(linePointer[18]); // lda #{9} -> R?L??_33_34 (index 16)
#endif
    vcsLdx2(linePointer[4]);  // ldx #{2} -> R?L??_13_14 (index 6)
    vcsSta3(GRP0);
    vcsSta3(RESP0);
    vcsSty3(GRP0);
    vcsStx3(GRP0);
    vcsLda2(linePointer[6]);  // lda #{3} -> R?L??_15_16 (index 7)
    vcsSta3(GRP0);
    vcsLdx2(linePointer[14]); // ldx #{7} -> R?L??_29_30 (index 14)
    vcsLda2(linePointer[9]);  // lda #{5} -> R?L??_19_20 (index 9)
    vcsSta3(GRP1);
    vcsLda2(linePointer[11]); // lda #{6} -> R?L??_23_24 (index 11)
    vcsSta3(GRP1);
    vcsSta3(RESP0);
    vcsStx3(GRP0);
    vcsSta3(RESP0);
    vcsLda2(linePointer[16]); // lda #{8} -> R?L??_33_34 (index 16)  (also used above as {9})
    vcsSta3(GRP0);
    // IF {8} == 0 -> pha else php
    if (linePointer[16] == 0) vcsPha3();
    else vcsPhp3();

    // end-of-kernel: choose based on free_cycles_at_end
#if FREE_CYCLES_AT_KERNEL_END == 1
    vcsSleep(5);
#else
    vcsLdx2(RIGHT_8);  // ldx #RIGHT_8 ; stx HMP1
    vcsStx3(HMP1);
#endif
}

//---------------------------------
//   Paddles (left port: INPT0 / INPT1 -> p0 / p1)
//
// Same scheme as the 7800 build: dump the caps (VBLANK D7) every other frame,
// release them at the top of the next frame, and sample INPT0/1 at fixed
// points until the next dump. Each latch holds the last sample index at which
// its paddle was still uncharged, i.e. the paddle position. The kernel lines
// have no spare cycles, so samples ride in the existing sleeps: once at the top
// of the frame and once per row-to-row filler line (14 per frame, ~13 lines
// apart). The ARM can't see INPTx during overblank, so those lines aren't
// counted.
//---------------------------------
#define PADDLE_MAX 31

uint8_t paddle_count = 0;
uint8_t paddle_latch[2] = {0, 0};

// 8 cycles on the bus (2x lda abs); clobbers A
#define PADDLE_SAMPLE() do { \
        if (!(vcsRead4(INPT0) & 0x80)) paddle_latch[0] = paddle_count; \
        if (!(vcsRead4(INPT1) & 0x80)) paddle_latch[1] = paddle_count; \
        if (paddle_count != 255) paddle_count++; \
    } while (0)

RAM_FUNC void renderDisplayFrame(uint8_t evenFrame) {
    const uint8_t *linePtr = videoRAM;
    bool kernel_a = false;
    uint8_t colubk;

    // odd frames start a paddle cycle: the caps were dumped at the end of the
    // previous frame and are released by the VBLANK write below
    if (!evenFrame) {
        paddle_count = 0;
        paddle_latch[0] = 0;
        paddle_latch[1] = 0;
    }

    positioningTiaElement(1, P1_POSITION);
    uint8_t missle_offset = evenFrame ? M0_POS : (M0_POS + 4);
    positioningTiaElement(2, missle_offset);
    positioningTiaElement(3, missle_offset);
    vcsSta3(WSYNC);
    vcsSta3(HMOVE);
    
    vcsLda2(txtColorRAM[0]);
    vcsSta3(COLUP0);
//        vcsLda2(colRow_1); // we use same color for P0 and P1
    vcsSta3(COLUP1);

    vcsLda2(COL_BORDER);
    vcsSta3(COLUPF);
    vcsLda2(BALL_1_CLK | PF_PRIORITY | PF_REFLECT);
    vcsSta3(CTRLPF);

    vcsLda2(BORDER_SHAPE);
    vcsSta3(PF0);
    vcsLda2(THREE_COPIES_CLOSE);
    vcsSta3(NUSIZ0);
    vcsSta3(NUSIZ1);

    vcsLda2(LEFT74_14);
    vcsSta3(HMP0);
    vcsLda2(LEFT74_4);   // LEFT74_4 and RIGHT_4
    vcsSta3(HMM0);
    vcsSta3(HMM1);
    vcsLda2(RIGHT_8);
    vcsSta3(HMP1);

    vcsLda2(0);
    vcsSta3(COLUBK);

    vcsWrite5(VBLANK, 0); // disable blanking

#if PAL
    vcsSta3(WSYNC);
    vcsSta3(WSYNC);
#endif
    vcsSta3(WSYNC);
    vcsSta3(WSYNC);

    colubk = bkColorRAM[0];
    vcsLda2(colubk);
    vcsSta3(COLUBK);

    // DELAY_X_CYCLES 48
    // 62 + evenFrame cycles total: paddle sample (8) + audio dither (10) +
    // restore A (2) + sleep (sleep parity unchanged, so the vcsJmp3 placement
    // is the same as before)
    PADDLE_SAMPLE();
    audio_dither(AUDIO_STEP_TOP);
    vcsLda2(colubk);
    vcsSleep(42 + evenFrame); // we skip 14 (odd frame) 15(even frame)
                              // cycles of bankswitching code here

    if (evenFrame){
        kernel_a = true;
        vcsSleep(6);
    } else {
        vcsLda2(linePtr[0]); //    #R{1}L01_01_02              ;2
        vcsLdx2(LEFT74_8 | linePtr[19]); //#LEFT74_8 | R{1}L01_BIT0_   ;2
        vcsSta3(HMOVE);
    }

    for (uint8_t row = 0; row < NUM_OF_ROWS; row++) {
        if (kernel_a){ // KERNEL_A
            for (uint8_t line = 0; line < TEXT_HEIGHT; line++) {
                KERNEL_1_line(linePtr, SET_SP);
                line++;
                linePtr += 20;
                KERNEL_2_line(linePtr, USE_ENAM1,  bkColorRAM[(row * (TEXT_HEIGHT + 1 )) + line++]);
                linePtr += 20;
                KERNEL_1_line(linePtr, FREE_CYCLES);
                line++;
                linePtr += 20;
                KERNEL_2_line(linePtr, USE_ENAM0,  bkColorRAM[(row * (TEXT_HEIGHT + 1 )) + line]);
                linePtr += 20;
            }
            // KERNEL_A_END
            vcsSta3(RESP0); //3  @1
            vcsSta3(HMOVE); //3  @4    1 cycle late
            vcsLda2(0);     //2  @6
            vcsSta3(GRP0);  //3  @9
            vcsSta3(GRP1);  //3  @12

            vcsLda2( bkColorRAM[(row * (TEXT_HEIGHT + 1 )) + 12] );
            vcsSta3(COLUBK);
            if(row < (NUM_OF_ROWS - 1 )){
                // KERN_A_TO_B 
                // COLOR_ROW
                //ldx    rowIndex              ;3
                //lda    colRow_0,X            ;4
                vcsLda2(txtColorRAM[row + 1]);
                vcsSta3(COLUP0);
                //lda    colRow_1,X            ;4
                vcsSta3(COLUP1);
                //inc    rowIndex              ;5

                //RESET_SP_ENAM1
                vcsLdx2(ENAM1);
                vcsTxs2();

                // FILLER_LINES
#if PAL
                vcsSta3(WSYNC);
                vcsSta3(WSYNC);
#endif
                vcsSta3(WSYNC);

                vcsLda2( bkColorRAM[(row + 1) * (TEXT_HEIGHT + 1 )] );
                vcsSta3(COLUBK);
                // DELAY_X_CYCLES {3}
//              	vcsJmp3();
                // 57 cycles: paddle sample (8) + audio dither (10) + sleep; A
                // is reloaded below
                PADDLE_SAMPLE();
                audio_dither(AUDIO_STEP_ROW(row));
                vcsSleep(39);

                vcsLda2(LEFT74_8);
                vcsSta3(HMP1);
                // PREP_KERNEL_B {1}
                vcsLda2(linePtr[0]); //    #R{1}L01_01_02              ;2
                vcsLdx2(LEFT74_8 | linePtr[19]); //#LEFT74_8 | R{1}L01_BIT0_   ;2

                vcsSta3(HMOVE);
            }
        } else { // KERNEL_B
            for (uint8_t line = 0; line < TEXT_HEIGHT; line++) {
                KERNEL_2_line(linePtr, USE_ENAM1,  bkColorRAM[(row * (TEXT_HEIGHT + 1 )) + line++]);
                linePtr += 20;
                KERNEL_1_line(linePtr, FREE_CYCLES);
                line++;
                linePtr += 20;
                KERNEL_2_line(linePtr, USE_ENAM0,  bkColorRAM[(row * (TEXT_HEIGHT + 1 )) + line++]);
                linePtr += 20;
                KERNEL_1_line(linePtr, SET_SP);
                linePtr += 20;
            }
            vcsSta3(RESP0); //3  @1
            vcsLda2(0);     //2  @6
            vcsSta3(GRP0);  //3  @9
            vcsSta3(GRP1);  //3  @12

            vcsLda2( bkColorRAM[(row * (TEXT_HEIGHT + 1 )) + 12] );
            vcsSta3(COLUBK);

            if(row < (NUM_OF_ROWS - 1) ){
                // KERNEL_B_TO_A 

                // COLOR_ROW
                vcsLda2(txtColorRAM[row + 1]);
                vcsSta3(COLUP0);
                vcsSta3(COLUP1);
                vcsLdx2(ENAM1);
                vcsTxs2();
                // FILLER_LINES
#if PAL
                vcsSta3(WSYNC);
                vcsSta3(WSYNC);
#endif
                vcsSta3(WSYNC);

                colubk = bkColorRAM[(row + 1) * (TEXT_HEIGHT + 1 )];
                vcsLda2(colubk);
                vcsSta3(COLUBK);
                // DELAY_X_CYCLES {2}
                // 64 cycles: paddle sample (8) + audio dither (10) + restore
                // A (2) + sleep; the next KERNEL_2_line stores A before
                // loading it
                PADDLE_SAMPLE();
                audio_dither(AUDIO_STEP_ROW(row));
                vcsLda2(colubk);
                vcsSleep(44);

                vcsLdx2(RIGHT_8);
                vcsStx3(HMP1);
            }
        }
        kernel_a = !kernel_a;
    }
    if (evenFrame) {
        vcsWrite5(VBLANK, 0x82); // enter blanking, dump paddle caps
        // end of a 2-frame paddle cycle: publish the readings
        global_inputs[0] = paddle_latch[0] > PADDLE_MAX ? PADDLE_MAX : paddle_latch[0];
        global_inputs[1] = paddle_latch[1] > PADDLE_MAX ? PADDLE_MAX : paddle_latch[1];
    } else {
        vcsWrite5(VBLANK, 2); // enter blanking
    }
}

const uint8_t uls[ROW_LENGTH / 2] = {3,4,5,4,5,4,5,5,5,5,5,5,5,4,5,4,5,4};
const uint8_t lls[ROW_LENGTH / 2] = {1,0,1,0,1,0,1,1,1,1,1,1,1,0,1,0,1,0};

// write ASCII char at text cell position (col, row)
RAM_FUNC void vram_write_char_at(uint8_t col, uint8_t row, char c){
    uint8_t pair = col >> 1;
    int rowBase = row * TEXT_HEIGHT * 20;
    for (uint8_t line = 0; line < TEXT_HEIGHT; line++) {
        int vline = line * 20;
        if(col & 1){
            if(col == 1){
                videoRAM[rowBase + vline + 19] = (gfxArray[c-32][line]<<1) & 0x02;
                videoRAM[rowBase + vline] |= gfxArray[c-32][line]>>lls[pair];
            }else{
                videoRAM[rowBase + vline + pair ] |= gfxArray[c-32][line]<<lls[pair];
            }
        }else{
            videoRAM[rowBase + vline + pair] = gfxArray[c-32][line]<<uls[pair];
        }
        if(pair == 0 || pair == 2){
            videoRAM[rowBase + vline + 18] = (videoRAM[rowBase + vline] & 0x07) | (videoRAM[rowBase + vline + 2] & 0xF8);
        }
    }
}

RAM_FUNC void vram_del_char_at(uint8_t col, uint8_t row){
    uint8_t pair = col >> 1;
    int rowBase = row * TEXT_HEIGHT * 20;
    for (uint8_t line = 0; line < TEXT_HEIGHT; line++) {
        int vline = line * 20;
        if(col & 1){
            if(col == 1){
                videoRAM[rowBase + vline + 19] = 0;
            }
            videoRAM[rowBase + vline + pair] &= 0xF0;
        }else{
            videoRAM[rowBase + vline + pair] &= 0x0F;
        }
        if(pair == 0 || pair == 2){
            videoRAM[rowBase + vline + 18] = (videoRAM[rowBase + vline] & 0x07) | (videoRAM[rowBase + vline + 2] & 0xF8);
        }
    }
}

RAM_FUNC void vram_put_underscore(uint8_t col, uint8_t row) {
    // BUGBUG: Hacky
    uint8_t pair = col >> 1;
    int rowBase = row * TEXT_HEIGHT * 20;
    uint8_t line = TEXT_HEIGHT - 1;
    int vline = line * 20;
    if(col & 1){
        if(col == 1){
            videoRAM[rowBase + vline + 19] = 0x02;
            videoRAM[rowBase + vline] |= 0x0f >>lls[pair];
        }else{
            videoRAM[rowBase + vline + pair ] |= 0x0f <<lls[pair];
        }
    }else{
        videoRAM[rowBase + vline + pair] = 0x0f <<uls[pair];
    }
    if(pair == 0 || pair == 2){
        videoRAM[rowBase + vline + 18] = (videoRAM[rowBase + vline] & 0x07) | (videoRAM[rowBase + vline + 2] & 0xF8);
    }
}

RAM_FUNC void vram_del_underscore(uint8_t col, uint8_t row) {
    // BUGBUG: Hacky
    uint8_t pair = col >> 1;
    int rowBase = row * TEXT_HEIGHT * 20;
    uint8_t line = TEXT_HEIGHT - 1;
    int vline = line * 20;
    if(col & 1){
        if(col == 1){
            videoRAM[rowBase + vline + 19] = 0x00;
            videoRAM[rowBase + vline] &= 0xf0 >>lls[pair];
        }else{
            videoRAM[rowBase + vline + pair ] &= 0xf0 <<lls[pair];
        }
    }else{
        videoRAM[rowBase + vline + pair] = 0x0;
    }
    if(pair == 0 || pair == 2){
        videoRAM[rowBase + vline + 18] = 0;
    }
}

RAM_FUNC void vram_write_uint16(uint8_t col, uint8_t row, uint16_t val) {
    vram_write_char_at(col + 0, row, '0' + (val / 10000));
    vram_write_char_at(col + 1, row, '0' + ((val / 1000) % 10));
    vram_write_char_at(col + 2, row, '0' + ((val / 100) % 10));
    vram_write_char_at(col + 3, row, '0' + ((val / 10) % 10));
    vram_write_char_at(col + 4, row, '0' + (val % 10));
}

RAM_FUNC void vram_write_uint8(uint8_t col, uint8_t row, uint8_t val) {
    vram_write_char_at(col + 0, row, '0' + (val / 100));
    vram_write_char_at(col + 1, row, '0' + ((val / 10) % 10));
    vram_write_char_at(col + 2, row, '0' + (val % 10));
}

RAM_FUNC uint8_t vram_write_str_at(uint8_t col, uint8_t row, const char *str) {
    while (col < ROW_LENGTH) {
        const char c = *(str++);
        if (c == '\0') {
            break;
        }
        vram_write_char_at(col++, row, c);
    }
    return col;
}

const uint8_t _NOTES[] = {
    'c', 'C', 'd', 'D', 'e', 'f', 'F', 'g', 'G', 'a', 'A', 'b'
};

const uint8_t mod10(uint8_t val) {
    return (val%10 + 10)%10;
}

// this code can be used by emulators to autodetect KeyPortari
const uint8_t _AUTODETECT_[] = "KEYPORTARI"; // autodetect code

// get the currently active key and reset it.
RAM_FUNC uint8_t get_key(){
    char r = active_key;
    active_key = '\0';
    return r;
}

void refresh_source_display() {
    for (uint8_t row = 0; row < NUM_OF_ROWS; row++) {
        if (!row_status[row]) {
            continue;
        }
        for (uint8_t col = 0; col < ROW_LENGTH; col++) {
            char c = repl_get_char(row, col);
            if (c == '\0') c = ' ';
            vram_write_char_at(col, row, c);
        }
        row_status[row] = 0;
        break;
    }
} 

void refresh_status_bar() {
    uint8_t col = 0;
    uint8_t row = NUM_OF_ROWS - 1;

    if (test_mode(MF_ESCAPE)) {
        col = vram_write_str_at(col, row, "(U)pdate (P)");
        col = vram_write_str_at(col, row, test_mode(MF_PLAY) ? "ause" : "lay ");
        col = vram_write_str_at(col, row, " (L)ibrary (I)ns");
        return;
    }

    for (uint8_t ch = 0; ch < MAX_CHANNELS; ch++) {
        uint8_t note = channel_note[ch];
        vram_write_char_at(col++, row, 'N');
        vram_write_char_at(col++, row, '0' + ch);
        vram_write_char_at(col++, row, ':');
        if (note == 0) {
            vram_write_char_at(col++, row, '.');
            vram_write_char_at(col++, row, '.');
        } else {
            note -= 1; // make it 0 indexed
            uint8_t nc = note % 12;
            uint8_t no = note / 12;
            vram_write_char_at(col++, row, _NOTES[nc]);
            vram_write_char_at(col++, row, '1' + no);
        }
    }

    vram_write_char_at(col++, row, ' ');
    vram_write_char_at(col++, row, test_mode(MF_UPDATE) ? 'U' : '.');
    vram_write_char_at(col++, row, test_mode(MF_SWAP) ? 'S' : '.');
    vram_write_char_at(col++, row, test_mode(MF_PLAY) ? '>' : '.');
    vram_write_char_at(col++, row, test_mode(MF_INSERT) ? 'I' : '.');
    vram_write_char_at(col++, row, ' ');
    vram_write_char_at(col++, row, 'M');
    vram_write_uint8(col++, row, output_queue_length);
    col += 2;
    vram_write_char_at(col++, row, ' ');
    if (error_code > 0) {
        vram_write_char_at(col++, row, 'E');
        vram_write_uint8(col++, row, error_code);
    } 
    while (col < ROW_LENGTH) {
        vram_write_char_at(col++, row, ' ');
    }

}

extern const uint8_t *example_library[EXAMPLE_LIBRARY_SIZE];

int elf_main(uint32_t* args)
{

	// Always reset PC first, cause it's going to be close to the end of the 6507 address space
	vcsJmp3();
	
	// Init TIA and RIOT RAM
	vcsLda2(0);
	for (int i = 0; i < 256; i++) {
		vcsSta3(i);
	}

    vcsCopyOverblankToRiotRam();

    vcsStartOverblank();

    repl_init();
    init_context(repl_storage, progRAM0, progRAM1, repl_index, MAX_PROGRAM_SIZE, ROW_LENGTH);
    reset_compiler_state();
    reset_playback_state();

    repl_load_data(example_library[0]);

    //refresh_source_display();
    uint8_t last_col = repl_cursor.col;
    uint8_t last_row = repl_cursor.row;
    Cursor last_channel_playback_cursor[MAX_CHANNELS];
    for (int i = 0; i < MAX_CHANNELS; i++) {
        last_channel_playback_cursor[i] = channel_playback_cursor[i];
    }

    // run
	uint16_t frameCount = 0;
    bool key_restrainer = false;
	while (1) {

        if (test_mode(MF_UPDATE)) {
            // load program
            int state = compile_token();
            if (state <= 0) {
                clear_mode(MF_UPDATE);
                if (state == 0) {
                    set_mode(MF_SWAP);
                } // else it failed, keep the last program
            }

        } else {
            uint8_t user_input = get_key();
            repl_process_key(user_input);
        }

        if (test_mode(MF_PLAY)) {
            // run program
            int state = update_channels();
            if (state <= 0) {
                if (test_mode(MF_SWAP)) {
                    clear_mode(MF_SWAP);
                    swap_code_buffers();
                }
                reset_playback_state();
            }
        } else if (test_mode(MF_SWAP)) {
            clear_mode(MF_SWAP);
            swap_code_buffers();
            reset_playback_state();
        }

        vram_del_underscore(last_col, last_row);
        last_col = repl_cursor.col;
        last_row = repl_cursor.row;
        vram_put_underscore(last_col, last_row);

        for (int i = 0; i < MAX_CHANNELS; i++) {
           vram_del_underscore(last_channel_playback_cursor[i].col, last_channel_playback_cursor[i].row);
           last_channel_playback_cursor[i] = channel_playback_cursor[i];
           vram_put_underscore(last_channel_playback_cursor[i].col, last_channel_playback_cursor[i].row);
        }

        refresh_source_display();
        refresh_status_bar();

        // compute audio while the ARM is free; only bus writes after overblank
        if (test_mode(MF_PLAY)) {
            update_controls();
            update_audio();
        } else {
            clear_audio();
        }

		vcsEndOverblank();
        write_audio();

        renderDisplayFrame(frameCount & 1);

        uint8_t SWCHA_val = vcsRead4(SWCHA);

        vcsStartOverblank();
        frameCount = frameCount + 1;

        // process key press
        if (SWCHA_val != 0b11111111 && !key_restrainer) {
          active_key = SWCHA_val;
          key_restrainer = true;

        } else if(SWCHA_val == 0b11111111 ) {
          key_restrainer = false;

        }

  	}
}

