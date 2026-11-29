using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Numerics;
using System.Threading.Tasks;
using Dalamud.Bindings.ImGui;
using Dalamud.Interface;
using SenpanCompanion.Api;
using SenpanCompanion.Services;

namespace SenpanCompanion.Windows;

/// <summary>
/// Gil lottery operator panel, the same flow as the raffle page: pick a lottery, see
/// its pot and how it splits, add entrants (tickets, or gil in a single-entry lottery,
/// with nearby-player quick-fill), record payments, and draw a winner (pick -> confirm,
/// or pick another for one who isn't there). Lotteries are made on the website. Only
/// what is paid reaches the pot and the draw, and the pot is the server's: every write
/// re-reads it, and a change from any console marks the page stale.
/// </summary>
internal sealed class GilLotteryTab : TabBase
{
    private readonly SenpanApi api;
    private readonly NearbyPlayers nearby;

    private List<GilLottery> lotteries = new();
    private long selectedId;
    private GilLottery? lottery;
    private List<GilLotteryEntry> entries = new();

    private string charName = string.Empty;
    private string world = string.Empty;
    private int amount = 1;
    private bool markPaidOnAdd = true;

    // Payment popup state: one popup is open at a time, and OpenPaymentPopup reseeds it.
    private int payTo = 1;

    public GilLotteryTab(SenpanApi api, NearbyPlayers nearby)
    {
        this.api = api;
        this.nearby = nearby;
    }

    /// <summary>Reloads the lottery list and, if one is open, it and its entries.</summary>
    protected override async Task LoadAsync()
    {
        var selected = this.selectedId;
        var list = await this.api.ListGilLotteriesAsync();
        (GilLottery Lottery, List<GilLotteryEntry> Entries)? opened = selected != 0 ? await this.ReadAsync(selected) : null;
        await Apply(() =>
        {
            this.lotteries = list.Lotteries.ToList();
            // Only if the selection has not moved on while this was in flight.
            if (opened is { } read && this.selectedId == selected)
                (this.lottery, this.entries) = read;
        });
    }

    private async Task<(GilLottery Lottery, List<GilLotteryEntry> Entries)> ReadAsync(long id)
    {
        var lottery = await this.api.GetGilLotteryAsync(id);
        var entries = await this.api.ListGilLotteryEntriesAsync(id);
        return (lottery, entries.Entries.ToList());
    }

    /// <summary>Reads the lottery again after a change, keeping it only if it is still the one shown.</summary>
    private async Task ReloadAsync(long id)
    {
        var (lottery, entries) = await this.ReadAsync(id);
        await Apply(() =>
        {
            if (this.selectedId != id)
                return;
            // A newly opened lottery's box starts at one ticket, or a single-entry
            // lottery's minimum, which its first entry must reach.
            if (this.lottery == null)
            {
                this.amount = lottery.EntryMode == GilLotteryEntryMode.Single
                    ? (int)Math.Clamp(lottery.MinGil, 1, int.MaxValue)
                    : 1;
            }
            this.lottery = lottery;
            this.entries = entries;
        });
    }

    private bool Single => this.lottery?.EntryMode == GilLotteryEntryMode.Single;

    /// <summary>The winner picked and not yet confirmed, from any console; null for none.</summary>
    private GilLotteryEntry? PendingWinner =>
        this.lottery is { Status: GilLotteryStatus.Open, WinnerEntryId: { } id }
            ? this.entries.FirstOrDefault(e => e.Id == id)
            : null;

    public void Draw()
    {
        this.DrawStatusLine();

        if (Ui.Button("Refresh##lotteries"))
            this.Run(this.LoadAsync);
        ImGui.SameLine();
        this.DrawPicker();

        if (this.lottery == null)
        {
            ImGui.TextDisabled("Select a lottery.");
            return;
        }

        ImGui.Separator();
        this.DrawHeader(this.lottery);

        Ui.Section(FontAwesomeIcon.UserPlus, "Add entrant");
        this.DrawAddEntry();

        Ui.Section(FontAwesomeIcon.Users, "Entrants");
        this.DrawEntries();

        Ui.Section(FontAwesomeIcon.Trophy, "Draw a winner");
        this.DrawWinnerControls();
    }

    private void DrawPicker()
    {
        var current = this.lotteries.FirstOrDefault(l => l.Id == this.selectedId);
        var preview = current != null ? $"{current.Title} ({StatusWord(current.Status)})" : "Select lottery...";

        ImGui.SetNextItemWidth(280);
        if (!ImGui.BeginCombo("##lotterypick", preview))
            return;
        foreach (var l in this.lotteries)
        {
            if (ImGui.Selectable($"{l.Title} ({StatusWord(l.Status)})##l{l.Id}", l.Id == this.selectedId))
                this.Open(l.Id);
        }
        ImGui.EndCombo();
    }

    private void Open(long id)
    {
        this.selectedId = id;
        // Clear the previous lottery at once, and only write back a read that still
        // matches the selection, so nothing acts on a lottery that isn't on screen.
        this.lottery = null;
        this.entries = new List<GilLotteryEntry>();
        this.Run(() => this.ReloadAsync(id));
    }

    private static string StatusWord(GilLotteryStatus status) => status == GilLotteryStatus.Open ? "open" : "closed";

    private static string Gil(long amount) => amount.ToString("N0", CultureInfo.InvariantCulture) + " gil";

    private void DrawHeader(GilLottery l)
    {
        ImGui.Text(l.Title);
        ImGui.SameLine();
        ImGui.TextDisabled($"- {StatusWord(l.Status)}, {l.EntryCount} entered");

        UiText.WrappedColored(Ui.SuccessColor, $"Pot: {Gil(l.Pot)}");
        ImGui.TextDisabled(
            $"Winner {l.WinnerPercent}%: {Gil(l.Prize)}  *  House {l.HousePercent}%: {Gil(l.HouseCut)}  *  Seed {Gil(l.SeedGil)}");
        ImGui.TextDisabled(this.Single
            ? $"Single entry: {DescribeRange(l)}  *  {l.Chances} entr{(l.Chances == 1 ? "y" : "ies")} in the draw"
            : $"{Gil(l.TicketPrice)} a ticket{(l.MaxTickets > 0 ? $", up to {l.MaxTickets} each" : string.Empty)}"
              + $"  *  {l.Chances} ticket{(l.Chances == 1 ? string.Empty : "s")} in the draw");
    }

    /// <summary>A single-entry lottery's limits in a line.</summary>
    private static string DescribeRange(GilLottery l)
    {
        if (l.MaxGil > 0)
            return $"{Gil(l.MinGil)} - {Gil(l.MaxGil)}";
        return l.MinGil > 0 ? $"from {Gil(l.MinGil)}" : "any amount";
    }

    private void DrawAddEntry()
    {
        if (this.lottery?.Status != GilLotteryStatus.Open)
        {
            UiText.WrappedDisabled("This lottery is closed - its pot is fixed, so entries can't be added.");
            return;
        }

        ImGui.SetNextItemWidth(160);
        ImGui.InputText("Name##lottoentry", ref this.charName, 64);
        ImGui.SameLine();
        ImGui.SetNextItemWidth(140);
        ImGui.InputText("World##lottoentry", ref this.world, 32);
        ImGui.SameLine();
        this.DrawNearbyPicker();

        ImGui.SetNextItemWidth(140);
        if (this.Single)
        {
            if (ImGui.InputInt("Gil##lottoamount", ref this.amount, 1000, 10000))
                this.amount = Math.Max(1, this.amount);
        }
        else if (ImGui.InputInt("Tickets##lottoamount", ref this.amount))
        {
            this.amount = Math.Max(1, this.amount);
        }
        ImGui.SameLine();
        ImGui.Checkbox("Paid##lottopaid", ref this.markPaidOnAdd);
        if (!this.Single)
        {
            ImGui.SameLine();
            ImGui.TextDisabled(Gil(this.lottery.TicketPrice * Math.Max(1, this.amount)));
        }
        ImGui.SameLine();

        var canAdd = !string.IsNullOrWhiteSpace(this.charName) && !string.IsNullOrWhiteSpace(this.world);
        if (!canAdd)
            ImGui.BeginDisabled();
        if (Ui.PrimaryButton("Add entrant##lotto"))
        {
            var id = this.selectedId;
            var single = this.Single;
            var entry = new GilLotteryEntryInput
            {
                CharacterName = this.charName.Trim(),
                World = this.world.Trim(),
                Tickets = single ? 0 : Math.Max(1, this.amount),
                Gil = single ? Math.Max(1, this.amount) : 0,
                Paid = this.markPaidOnAdd,
            };
            this.Run(async () =>
            {
                await this.api.AddGilLotteryEntryAsync(id, entry);
                await this.ReloadAsync(id);
                await Apply(() =>
                {
                    this.charName = string.Empty;
                    this.world = string.Empty;
                    this.amount = single ? (int)Math.Clamp(this.lottery?.MinGil ?? 1, 1, int.MaxValue) : 1;
                });
            });
        }
        if (!canAdd)
            ImGui.EndDisabled();
    }

    private void DrawEntries()
    {
        if (this.entries.Count == 0)
        {
            ImGui.TextDisabled("No entries yet.");
            return;
        }

        var open = this.lottery?.Status == GilLotteryStatus.Open;
        if (!ImGui.BeginTable("lottoentries", 6,
                ImGuiTableFlags.Borders | ImGuiTableFlags.RowBg | ImGuiTableFlags.ScrollY,
                new Vector2(0, 200)))
        {
            return;
        }

        ImGui.TableSetupColumn("Name");
        ImGui.TableSetupColumn("World");
        ImGui.TableSetupColumn(this.Single ? "Gil" : "Tickets", ImGuiTableColumnFlags.WidthFixed, 110);
        ImGui.TableSetupColumn("Paid", ImGuiTableColumnFlags.WidthFixed, 90);
        ImGui.TableSetupColumn("Draw", ImGuiTableColumnFlags.WidthFixed, 50);
        ImGui.TableSetupColumn("##actions", ImGuiTableColumnFlags.WidthFixed, 40);
        ImGui.TableHeadersRow();

        foreach (var entry in this.entries)
        {
            ImGui.TableNextRow();
            ImGui.TableNextColumn();
            ImGui.TextUnformatted(entry.CharacterName);
            ImGui.TableNextColumn();
            ImGui.TextUnformatted(entry.World);
            ImGui.TableNextColumn();
            // Entries merge per character and world, so one that paid and then added
            // more is only partly paid: show both, not a total that hides the rest.
            var (held, paid) = this.Single ? (entry.Gil, entry.PaidGil) : (entry.Tickets, entry.PaidTickets);
            var text = this.Single ? Gil(held) : held.ToString(CultureInfo.InvariantCulture);
            if (entry.PaymentState == GilLotteryEntryPaymentState.Partial)
            {
                ImGui.TextUnformatted(this.Single ? $"{Gil(paid)} / {text}" : $"{paid} / {text}");
                Ui.ItemTooltip($"{Gil(entry.PaidAmount)} paid, {Gil(entry.Due)} outstanding");
            }
            else
            {
                ImGui.TextUnformatted(text);
            }

            ImGui.TableNextColumn();
            this.DrawPaymentCell(entry, open);

            ImGui.TableNextColumn();
            ImGui.TextUnformatted(entry.Chances.ToString(CultureInfo.InvariantCulture));

            ImGui.TableNextColumn();
            if (open && Ui.DangerIconButton($"le{entry.Id}", FontAwesomeIcon.Trash, "Delete entrant"))
            {
                var id = this.selectedId;
                var entryId = entry.Id;
                this.Run(async () =>
                {
                    await this.api.DeleteGilLotteryEntryAsync(id, entryId);
                    await this.ReloadAsync(id);
                });
            }
        }

        ImGui.EndTable();
    }

    // -- Payment -------------------------------------------------------------

    /// <summary>
    /// The Paid column: how far the entry is paid, opening a popup that records a
    /// payment (in full, or so much of it for a part payment). A closed lottery's pot
    /// is fixed, so it only shows there.
    /// </summary>
    private void DrawPaymentCell(GilLotteryEntry entry, bool open)
    {
        var (label, color) = entry.PaymentState switch
        {
            GilLotteryEntryPaymentState.Paid => ("Paid", Ui.SuccessColor),
            GilLotteryEntryPaymentState.Partial => ("Partial", Ui.WarnColor),
            _ => ("Unpaid", Ui.InfoColor),
        };

        if (!open)
        {
            ImGui.TextColored(color, label);
            return;
        }

        ImGui.PushStyleColor(ImGuiCol.Text, color);
        var clicked = ImGui.SmallButton($"{label}##lottopay{entry.Id}");
        ImGui.PopStyleColor();
        Ui.ItemTooltip("Record a payment");
        if (clicked)
        {
            this.payTo = (int)Math.Min(int.MaxValue, Math.Max(1, this.Single ? entry.Gil : entry.Tickets));
            ImGui.OpenPopup(PaymentPopupId(entry));
        }

        this.DrawPaymentPopup(entry);
    }

    private static string PaymentPopupId(GilLotteryEntry entry) => $"##lottopaypopup{entry.Id}";

    private void DrawPaymentPopup(GilLotteryEntry entry)
    {
        if (!ImGui.BeginPopup(PaymentPopupId(entry)))
            return;

        var single = this.Single;
        var held = single ? entry.Gil : entry.Tickets;
        var paid = single ? entry.PaidGil : entry.PaidTickets;

        ImGui.TextUnformatted($"{entry.CharacterName} @ {entry.World}");
        Ui.Help((single ? Gil(held) : $"{held} ticket{(held == 1 ? string.Empty : "s")}")
                + (entry.PaidAmount > 0 ? $"  -  {Gil(entry.PaidAmount)} paid so far" : string.Empty));
        Ui.Help($"Outstanding: {Gil(entry.Due)}");
        ImGui.Separator();

        // Part payments: how much of the entry is paid in all once this is recorded.
        if (held > 1 && entry.PaymentState != GilLotteryEntryPaymentState.Paid)
        {
            ImGui.SetNextItemWidth(140);
            var changed = single
                ? ImGui.InputInt("Gil paid in all", ref this.payTo, 1000, 10000)
                : ImGui.InputInt("Tickets paid for", ref this.payTo);
            if (changed)
                this.payTo = (int)Math.Clamp(this.payTo, paid + 1, held);
            if (this.payTo < held)
                Ui.Help("Leaves the rest outstanding.");
        }

        ImGui.Separator();

        if (entry.PaymentState != GilLotteryEntryPaymentState.Paid && Ui.PrimaryButton("Mark paid##lotto"))
        {
            // All of it unless less was typed: a part payment names how much.
            long? to = this.payTo < held ? this.payTo : null;
            this.Settle(entry.Id, new GilLotterySettlement { Paid = to });
            ImGui.CloseCurrentPopup();
        }
        if (paid > 0)
        {
            ImGui.SameLine();
            if (Ui.DangerButton("Clear payment##lotto"))
            {
                // The only way to walk a payment back: nothing of the entry paid.
                this.Settle(entry.Id, null);
                ImGui.CloseCurrentPopup();
            }
        }
        ImGui.SameLine();
        if (Ui.Button("Cancel##lottopay"))
            ImGui.CloseCurrentPopup();

        ImGui.EndPopup();
    }

    /// <summary>Records a payment, or clears the entry's when <paramref name="settlement"/>
    /// is null, then re-reads the lottery so its pot and table reflect it.</summary>
    private void Settle(long entryId, GilLotterySettlement? settlement)
    {
        var id = this.selectedId;
        this.Run(async () =>
        {
            if (settlement != null)
                await this.api.SettleGilLotteryEntryAsync(id, entryId, settlement);
            else
                await this.api.UnsettleGilLotteryEntryAsync(id, entryId);
            await this.ReloadAsync(id);
        });
    }

    private void DrawWinnerControls()
    {
        if (this.lottery?.Status == GilLotteryStatus.Closed)
        {
            ImGui.TextDisabled(this.lottery.WinnerName is { } won
                ? $"Closed. Winner: {won} - {Gil(this.lottery.Prize)}"
                : "Closed without a winner.");
            return;
        }

        if (this.PendingWinner is { } pending)
        {
            UiText.WrappedColored(new Vector4(0.3f, 0.9f, 0.4f, 1f),
                $"Drawn winner: {pending.CharacterName} @ {pending.World} - wins {Gil(this.lottery?.Prize ?? 0)}");
            UiText.WrappedDisabled("Not shown publicly until confirmed. Not there to claim it? Draw another.");

            var id = this.selectedId;
            if (Ui.PrimaryButton("Confirm winner##lotto"))
            {
                var confirm = new GilLotteryWinnerConfirm { WinnerEntryId = pending.Id };
                this.Run(async () =>
                {
                    await this.api.VerifyGilLotteryWinnerAsync(id, confirm);
                    await this.ReloadAsync(id);
                });
            }
            ImGui.SameLine();
            if (Ui.Button("Draw another##lotto"))
            {
                var choice = new GilLotteryWinnerChoice { Replaces = pending.Id };
                this.Run(async () =>
                {
                    await this.api.PickAnotherGilLotteryWinnerAsync(id, choice);
                    await this.ReloadAsync(id);
                });
            }
            return;
        }

        var nothingPaid = this.lottery?.Chances == 0;
        if (nothingPaid)
            ImGui.BeginDisabled();
        if (Ui.PrimaryButton("Pick a winner##lotto"))
        {
            var id = this.selectedId;
            this.Run(async () =>
            {
                await this.api.PickGilLotteryWinnerAsync(id);
                await this.ReloadAsync(id);
            });
        }
        if (nothingPaid)
            ImGui.EndDisabled();
        ImGui.SameLine();
        ImGui.TextDisabled(this.Single
            ? "One chance per entry that has paid the minimum."
            : "One chance per paid ticket.");
    }

    private void DrawNearbyPicker()
    {
        if (!ImGui.BeginCombo("##lottonearby", "Nearby...", ImGuiComboFlags.NoArrowButton))
            return;
        foreach (var np in this.nearby.Snapshot())
        {
            if (ImGui.Selectable($"{np.Name} ({np.World})##lotto"))
            {
                this.charName = np.Name;
                this.world = np.World;
            }
        }
        ImGui.EndCombo();
    }
}
