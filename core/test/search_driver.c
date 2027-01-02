// For search_check.py. Reads one target per line, writes "count sura.aya sura.aya ...".
#include <locale.h>
#include <stdio.h>
#include <string.h>
#include "../quran_core.h"

int main(void) {
    static char        line[1 << 16];
    static wchar_t     target[1 << 14];
    static quran_loc_t locs[QURAN_AYAS_LEN];
    if (!setlocale(LC_ALL, "C.UTF-8")) return 1;
    while (fgets(line, sizeof line, stdin)) {
        line[strcspn(line, "\n")] = '\0';
        if (mbstowcs(target, line, sizeof target / sizeof *target) == (size_t) -1) return 1;
        int n = quran_search_locs(locs, target, true);
        printf("%d", n);
        for (int i = 0; i < n; ++i) printf(" %d.%d", QURAN_SURA(locs[i]) + 1, QURAN_AYA(locs[i]) + 1);
        putchar('\n');
    }
    return 0;
}
