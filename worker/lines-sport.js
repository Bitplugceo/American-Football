/* Design: What the line recorder has to know about American football. The market numbers are SportyBet's own (Sportradar's), so a line of either bookmaker
   stands under the same number, overtime counted unless it says otherwise:
     219 winner    223 handicap    225 total    227, 228 points of the home and away team    236.1 to 236.4 total of a quarter    303.1 to 303.4 handicap of a quarter
     68 total, 66 handicap, 69 and 70 team points of the first half    90ot total of the second half with overtime */
export const PREFIX = "af/v1/lines/", CLOUDBET = "american_football", SPORTRADAR = 16;
const MAIN = ["moneyline", "handicap", "totals", "totals_period_first_half", "team_totals", "team_total_period_first_half", "handicap_period_first_half"], MORE = ["quarter_total", "quarter_handicap", "totals_period_second_half"];
export const READS = {
  next: [0, 3, 15, 5, MAIN], "next more": [0, 3, 30, 10, MORE], later: [3, 10, 45, 0, MAIN], night: [10, 30, 120, 0, MAIN], days: [30, 102, 180, 0, MAIN], week: [102, 198, 360, 0, MAIN], "days more": [3, 102, 240, 0, MORE],
};
export const BLOCKED = /simulated|\bsrl\b|virtual|esport|cyber|madden/i;
/* SportyBet's markets that are kept, and Cloudbet's names for them. line: the name of the line in its answer; part: the name of the quarter number */
export const SPORTY = ["225", "68", "227", "228", "223", "219", "69", "70", "66", "236", "303", "90"];
export const CLOUD = {
  moneyline: { to: "219" }, handicap: { to: "223", line: "handicap" }, totals: { to: "225", line: "total" }, totals_period_first_half: { to: "68", line: "total" }, team_totals: { to: ["227", "228"], line: "total" },
  team_total_period_first_half: { to: ["69", "70"], line: "total" }, handicap_period_first_half: { to: "66", line: "handicap" }, totals_period_second_half: { to: "90ot", line: "total" },
  quarter_total: { to: "236.", line: "total", part: "quarter" }, quarter_handicap: { to: "303.", line: "handicap", part: "quarter" },
};
/* markets seen from the home side, the pairs that change places when a bookmaker lists the teams the other way round, and the markets that say how early a game was seen.
   MOVE: a line that shifts less than this is no move */
export const SIDED = /^(219|223|66|303\.\d)$/, SWAP = { 227: "228", 228: "227", 69: "70", 70: "69" }, FULL = ["219", "223", "225"], TOTAL = "225", MOVE = 0.25;
/* how a game can end (status in Sportradar's list): after regular time, after overtime */
export const ENDED = [100, 110], VOID = [70, 80, 90, 91, 92, 93];
