# ---
# summary: Provides a URL-selectable final-results state for visual UX review.
# ---
extends Node

const FinalResultsPresenterScript: GDScript = preload("res://game/scripts/final_results_presenter.gd")


class ReviewViewModel:
    extends RefCounted

    var local_player_id: String = "player_1"
    var snapshot: Dictionary = {}

    func get_player_index(player_id: String) -> int:
        return int(player_id.trim_prefix("player_")) - 1


func _ready() -> void:
    var configuration: Dictionary = _review_configuration()
    var player_count: int = clampi(int(configuration.get("player_count", "6")), 2, 6)
    var local_player_number: int = clampi(int(configuration.get("local_player", "1")), 1, player_count)
    var language: String = str(configuration.get("language", "en"))

    var canvas_layer: CanvasLayer = CanvasLayer.new()
    canvas_layer.layer = 20
    add_child(canvas_layer)
    var view_model: ReviewViewModel = ReviewViewModel.new()
    view_model.local_player_id = "player_%d" % local_player_number
    view_model.snapshot = {"final_settlement": _settlement(player_count)}
    var presenter: FinalResultsPresenter = FinalResultsPresenterScript.new()
    add_child(presenter)
    presenter.setup(canvas_layer, view_model, language)
    presenter.refresh()


func _review_configuration() -> Dictionary:
    if not OS.has_feature("web"):
        return {}
    var configuration_json: Variant = JavaScriptBridge.eval(
        "JSON.stringify(Object.fromEntries(new URLSearchParams(window.location.search)))",
        true
    )
    assert(configuration_json is String)
    var parsed: Variant = JSON.parse_string(configuration_json as String)
    assert(parsed is Dictionary)
    return parsed as Dictionary


func _settlement(player_count: int) -> Dictionary:
    var ranking_ids: Array[String] = ["player_2", "player_5", "player_3", "player_6", "player_1", "player_4"]
    var awards: Array[int] = [501_000, 300_000, 200_000, 0, 0, 0]
    var balances: Array[int] = [325_000, 18_400, 0, 0, 0, 0]
    var standings: Array[Dictionary] = []
    for index: int in range(player_count):
        var player_id: String = ranking_ids[index]
        if int(player_id.trim_prefix("player_")) > player_count:
            player_id = _first_unused_player_id(standings, player_count)
        var balance_micro: int = balances[index]
        var award_micro: int = awards[index]
        standings.append({
            "rank": index + 1,
            "player_id": player_id,
            "gameplay_balance_micro": balance_micro,
            "prize_award_micro": award_micro,
            "total_due_micro": balance_micro + award_micro,
        })
    return {
        "match_id": "final-results-review",
        "reason": "last_player_standing",
        "player_count": player_count,
        "total_final_prize_fund_micro": 1_001_000,
        "standings": standings,
    }


func _first_unused_player_id(standings: Array[Dictionary], player_count: int) -> String:
    for player_number: int in range(1, player_count + 1):
        var candidate: String = "player_%d" % player_number
        var used: bool = false
        for standing: Dictionary in standings:
            if str(standing.get("player_id", "")) == candidate:
                used = true
                break
        if not used:
            return candidate
    assert(false, "Review standings exhausted all player ids")
    return ""
