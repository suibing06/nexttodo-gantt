/** Clears dependency-chain selection when the user taps blank chart space. */
export function attachSelection(getSelected: () => string | null, setSelected: (id: string | null) => void): void {
  document.addEventListener("click", (event) => {
    const target = event.target as HTMLElement | null;
    // Pointer capture retargets a blank-plot click to .chart-scroll, so accept either container.
    if (getSelected() && target?.closest?.(".chart-scroll") && !target.closest(".bar")) setSelected(null);
  });
}
