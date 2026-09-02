# Scale-Relative Pitch Arithmetic

Scale-relative pitch arithmetic is a system for performing arithmetic on
musical pitches where integer values represent intervals measured in steps of
a selected musical scale.

The system distinguishes between **absolute pitches**, which include an
explicit octave, and **relative pitches**, which are represented by integers
and are interpreted relative to a base pitch or another pitch.

For example, using C major as the current scale:

    0 = C
    1 = D
    2 = E
    3 = F
    4 = G
    5 = A
    6 = B

With C4 as the base pitch:

    0 = C4
    1 = D4
    2 = E4
    3 = F4
    4 = G4
    5 = A4
    6 = B4
    7 = C5

The values represent **scale steps**, rather than semitones. Consequently,
the actual number of semitones represented by an interval depends on the
selected scale.

---

## 1. Pitch Class Arithmetic

### 1.1 Absolute and Relative Pitches

There are two types of values in the system.

An **absolute pitch** is a note with an explicitly specified octave:

    C4
    E4
    A5
    B7

A **relative pitch** is an integer representing a number of steps through the
current scale:

    0
    1
    2
    3
    ...
    15

Relative values do not specify an octave. Their meaning is determined by the
pitch to which they are applied.

For example, in C major:

    C4 + 0 = C4
    C4 + 1 = D4
    C4 + 2 = E4
    C4 + 3 = F4

The same relative interval can therefore produce different absolute pitches:

    C4 + 1 = D4
    E4 + 1 = F4
    A4 + 1 = B4

The integer `1` means "one scale step upward", rather than "one semitone
upward".

### 1.2 Addition

Addition combines a pitch with a relative scale interval.

    absolute pitch + relative interval = absolute pitch

For example:

    C4 + 3 = F4
    E4 + 2 = G4
    A4 + 1 = B4

Addition is commutative when one operand is an absolute pitch and the other is
a relative interval:

    E5 + 1 = F5
    1 + E5 = F5

Two relative intervals can also be added:

    1 + 2 = 3
    3 + 4 = 7

When the result is subsequently applied to a base pitch:

    C4 + (1 + 2) = C4 + 3 = F4

The addition of two absolute pitches is not defined:

    E3 + F7    invalid

There is no inherent musical interpretation for adding two absolute pitches
as pitches. This operation can therefore be treated as a type error.

### 1.3 Subtraction

Subtraction can be used to move an absolute pitch downward by a relative
scale interval:

    absolute pitch - relative interval = absolute pitch

For example:

    F4 - 3 = C4
    E4 - 2 = C4
    C5 - 1 = B4

Two relative intervals may also be subtracted:

    5 - 2 = 3

Subtraction of two absolute pitches has a useful interpretation. It produces
the scale-relative distance between them:

    E4 - C4 = 2
    G4 - C4 = 4
    C5 - C4 = 7

Thus:

    absolute pitch - absolute pitch = relative interval

This makes subtraction fundamentally different from addition when both
operands are absolute pitches.

### 1.4 Octave Transitions

Octaves are determined by crossing the boundary of the scale.

For a seven-note scale:

    C4 = degree 0
    D4 = degree 1
    E4 = degree 2
    F4 = degree 3
    G4 = degree 4
    A4 = degree 5
    B4 = degree 6
    C5 = degree 0 of the next octave

Consequently:

    A4 + 1 = B4
    B4 + 1 = C5

and:

    C5 - 1 = B4
    C5 - 7 = C4

An interval of `7` therefore represents one complete traversal of a
seven-note scale, regardless of the number of semitones contained in that
scale.

---

## 2. Modular Pitch Operations

In addition to ordinary `+` and `-` operations, the system provides modular
operations written as `%+` and `%-`.

The modular operations perform arithmetic within the pitch classes of the
current scale and discard octave displacement.

For a seven-note scale, the scale degree is therefore treated modulo 7.

### 2.1 Modular Addition

The `%+` operator adds a relative scale interval while wrapping around the
scale without changing the octave.

For C major:

    C4 %+ 1 = D4
    D4 %+ 1 = E4
    E4 %+ 1 = F4
    F4 %+ 1 = G4
    G4 %+ 1 = A4
    A4 %+ 1 = B4
    B4 %+ 1 = C4

Notice the difference between ordinary addition and modular addition:

    B4 + 1  = C5
    B4 %+ 1 = C4

The ordinary `+` operation preserves the absolute pitch progression and
therefore carries into the next octave.

The `%+` operation preserves the pitch class within the current octave.

More generally, for a scale containing `N` degrees:

    degree' = (degree + interval) % N

The octave is unchanged by `%+`.

### 2.2 Modular Subtraction

The `%-` operator performs the equivalent operation downward:

    C4 %- 1 = B4
    B4 %- 1 = A4
    A4 %- 1 = G4

Again, the octave does not change.

The difference between ordinary subtraction and modular subtraction is:

    C5 - 1  = B4
    C5 %- 1 = B5

The ordinary operation crosses the octave boundary, while the modular
operation wraps the scale degree within the current octave.

For a scale containing `N` degrees:

    degree' = (degree - interval) mod N

### 2.3 Modular Intervals

Because modular operations discard octave displacement, intervals that differ
by a complete scale traversal produce the same result.

For a seven-note scale:

    C4 %+ 1 = D4
    C4 %+ 8 = D4
    C4 %+ 15 = D4

Likewise:

    C4 %- 1 = B4
    C4 %- 8 = B4
    C4 %- 15 = B4

This makes `%+` and `%-` useful when the desired operation is concerned with
scale position or pitch class rather than absolute register.

### 2.4 Ordinary and Modular Arithmetic

The two forms of arithmetic can therefore be summarized as:

    +   move through the scale and preserve octave displacement
    -   move through the scale and preserve octave displacement

    %+  move through the scale modulo the scale size
    %-  move through the scale modulo the scale size

For a seven-note scale:

    B4 + 1  = C5
    B4 %+ 1 = C4

    C5 - 1  = B4
    C5 %- 1 = B5

The distinction is analogous to the difference between arithmetic on an
ordered sequence and arithmetic on a cyclic sequence.

---

## 3. Technical Representation

Each musical value is represented internally as a single `uint8_t`.

The eight bits are divided into three fields:

    76543210
    ||| |||| |
    ||| |||| +-- semitone-up flag
    ||| ++++---- scale degree
    +++--------- octave

The fields are:

    bits 7-5 : octave
    bits 4-1 : scale degree
    bit  0   : semitone-up flag

### 3.1 Octave Field

The three most significant bits represent the octave.

    000 = relative value
    001 = octave 1
    010 = octave 2
    011 = octave 3
    100 = octave 4
    101 = octave 5
    110 = octave 6
    111 = octave 7

An octave value of zero has a special meaning: it identifies the value as a
**relative scale interval**, rather than an absolute pitch.

Therefore:

    octave == 0  -> relative interval
    octave != 0  -> absolute pitch

This allows the representation itself to distinguish absolute and relative
values without requiring a separate type field.

### 3.2 Scale-Degree Field

The four bits in positions 4-1 represent the scale degree.

The field can represent values from 0 through 15.

For a seven-note scale, the first seven values correspond to the scale
degrees:

    0 = first scale degree
    1 = second scale degree
    2 = third scale degree
    3 = fourth scale degree
    4 = fifth scale degree
    5 = sixth scale degree
    6 = seventh scale degree

Larger values represent intervals spanning one or more complete traversals
of the scale.

For C major:

    0  = C
    1  = D
    2  = E
    3  = F
    4  = G
    5  = A
    6  = B
    7  = C + one octave
    8  = D + one octave
    ...
    15 = E + two octaves

The scale size determines how these values are converted into an octave and
scale degree.

### 3.3 Semitone-Up Field

Bit 0 represents a possible semitone alteration of the scale degree.

For example:

    C4  = octave 4, degree 0, semitone-up = 0
    C#4 = octave 4, degree 0, semitone-up = 1

    D4  = octave 4, degree 1, semitone-up = 0
    D#4 = octave 4, degree 1, semitone-up = 1

The semitone alteration is independent of the scale-degree arithmetic.

For example:

    B4  + 1 = C5
    B#4 + 1 = C#5

The scale operation changes the degree and octave as appropriate while
preserving the semitone-up flag.

### 3.4 Packing

A value can be constructed as:

    value = (octave << 5) | (degree << 1) | semitone_up

In C:

    uint8_t value =
        ((octave & 0x07) << 5) |
        ((degree & 0x0F) << 1) |
        (semitone_up & 0x01);

The fields can be extracted with:

    octave      = (value >> 5) & 0x07;
    degree      = (value >> 1) & 0x0F;
    semitone_up = value & 0x01;

### 3.5 String Conversion

Absolute pitches are represented as strings containing a note name and
octave:

    c1
    d1
    e1
    ...
    b7

Relative intervals are represented as decimal integers:

    0
    1
    2
    ...
    15

The conversion pipeline is therefore:

    string
       |
       v
    uint8_t
       |
       v
    arithmetic operation
       |
       v
    uint8_t
       |
       v
    string

The packed representation is an implementation detail; the textual
representation provides the user-facing musical notation.

### 3.6 Scale Dependency

The meaning of the scale-degree field depends on the currently selected
scale.

For a seven-note C major scale:

    degree 0 -> C
    degree 1 -> D
    degree 2 -> E
    degree 3 -> F
    degree 4 -> G
    degree 5 -> A
    degree 6 -> B

A different scale changes the mapping between scale degrees and semitones.

For example, the same scale interval `1` means the next note of the selected
scale, not necessarily one semitone.

The arithmetic engine therefore operates primarily on **scale degrees**.
The scale definition is responsible for translating a scale degree into an
actual chromatic pitch.