# O'Neill's Music of Ireland: test corpus

Forty tunes from *O'Neill's Music of Ireland* (Francis O'Neill, 1903; the music is in the public
domain), as transcribed in ABC by the contributors to the O'Neill's Project. They were taken from
John Chambers' copy of the project, <https://trillian.mit.edu/~jc/music/book/ONeills/_1850/>, block
files in `F/`, fetched in December 2026. Each file here is one tune, copied verbatim.

`scripts/abc_corpus_coverage.mjs` chose them, for coverage of the features the translator handles:

    node scripts/abc_corpus_coverage.mjs --per 3 --pick 40 --out test/abc/corpus/oneills F/*.abc

## License

The project's notice (<https://trillian.mit.edu/~jc/music/book/ONeills/_1850/Copyright.html>):

> This collection of ABC transcriptions is copyrighted 1997-2000 by the contributors to the
> O'Neill's Project. You are welcome to download anything here and use it, as long as you give
> credit to the transcribers, and take credit for any corrections or enhancements that you might
> make.
>
> This information is free; you can redistribute it and/or modify it under the terms of the GNU
> General Public License as published by the Free Software Foundation; either version 2 of the
> License, or (at your option) any later version.

The license text is in `COPYING`. The `.abc` files here and the goldens made from them (`.tmt`,
`.rt.abc`, `.warn`) are under that license. Nothing in them has been corrected.

## Transcribers

Each tune's own `Z:` line credits its transcriber (shown here without email addresses). The initials
ending each file name are those of the project block file it came from.

| File | Transcription (`Z:`) |
| --- | --- |
| `0038_good_morning_fair_maid_np.abc` | Transcribed by Norbert Paap |
| `0071_little_black_rose_jc.abc` | Transcribed by John Chambers |
| `0141_sloans_lamentation_hn.abc` | Transcribed by Henrik Norbeck (named by email address in the file) |
| `0185_foggy_dew_hn.abc` | Transcribed by Henrik Norbeck (named by email address in the file) |
| `0300_winter_is_past_jc.abc` | 1997 by John Chambers |
| `0310_banks_of_the_shannon_jc.abc` | 1999 by John Chambers |
| `0316_drimoleague_fair_jc.abc` | 1999 by John Chambers |
| `0317_maid_without_a_gown_jc.abc` | 1999 by John Chambers |
| `0417_no_longer_can_i_stay_hn.abc` | Transcribed by Henrik Norbeck (named by email address in the file) |
| `0539_fenian_stronghold_dw.abc` | Transcribed by Dave Wooldridge |
| `0561_silken_cravat_jw.abc` | transcribed by J.B. Walsh |
| `0593_take_back_the_virgin_page_jw.abc` | Transcribed by John B. Walsh |
| `0598_dermot_and_his_lass_jw.abc` | Transcribed by John Walsh |
| `0604_fishermans_song_jw.abc` | Transcribed by John Walsh |
| `0625_angels_whisper_jw.abc` | Transcribed by John Walsh |
| `0698_planxty_edmond_dodwell_jc.abc` | 1997 by John Chambers |
| `0736_kelly_the_rake_mh.abc` | Transcribed by Michael Hogan |
| `0801_con_caseys_jig_sf.abc` | Transcribed by Stephen Foy |
| `0811_dohertys_fancy_dp.abc` | Transcribed by Dan G. Petersen |
| `0932_wait_awhile_tk.abc` | Transcribed by Tom Keays |
| `1044_humors_of_dingle_hn.abc` | Transcribed by Henrik Norbeck (named by email address in the file) |
| `1088_house_in_the_glen_hn.abc` | Transcribed by Henrik Norbeck (named by email address in the file) |
| `1097_humors_of_ballydehob_hn.abc` | Transcribed by Henrik Norbeck (named by email address in the file) |
| `1118_swaggering_jig_mh.abc` | Transcribed by Michael Hogan |
| `1125_roudledum_mh.abc` | Transcribed by Michael Hogan |
| `1126_roudledum_ml.abc` | Transcribed by Michael D. Long, 1/9/99 |
| `1135_wild_colt_mh.abc` | Transcribed by Michael Hogan |
| `1160_up_and_down_again_sf.abc` | Transcribed by Stephen Foy |
| `1170_road_to_athlone_sf.abc` | Transcribed by Stephen Foy |
| `1186_bank_of_ireland_to.abc` | Transcribed by Trish O'Neil |
| `1228_bright_may_morning_to.abc` | Transcribed by Trish O'Neil |
| `1262_green_linnet_to.abc` | Transcribed by Trish O'Neil |
| `1324_miss_brady_to.abc` | Transcribed by Trish O'Neil |
| `1376_miss_johnson_bs.abc` | Transcribed by Bob Safranek |
| `1430_scolding_wife_bs.abc` | Transcribed by Bob Safranek |
| `1505_new_potatoes_jw.abc` | transcribed by John B. Walsh, 8/23/96 |
| `1525_monday_morning_jw.abc` | transcribed by John B. Walsh, 8/23/96 |
| `1583_mountain_top_mh.abc` | Transcribed by Michael Hogan |
| `1739_cooneys_hornpipe_bs.abc` | Transcribed by Bob Safranek |
| `1772_durangs_hornpipe_bs.abc` | Transcribed by Bob Safranek |
