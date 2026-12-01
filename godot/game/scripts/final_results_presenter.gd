# ---
# summary: Renders the immutable server-authoritative final settlement.
# ---
class_name FinalResultsPresenter
extends Node

const EvaMoneyScript: GDScript = preload("res://game/scripts/eva_money.gd")
const PlayerPawnLayerScript: GDScript = preload("res://game/scripts/player_pawn_layer.gd")
const BoldFont: FontFile = preload("res://fonts/Montserrat/Montserrat-Bold.otf")
const RegularFont: FontFile = preload("res://fonts/Montserrat/Montserrat-Regular.otf")

var canvas_layer: CanvasLayer
var view_model: Variant
var language: String = "en"
var settlement_signature: String = ""
var presentation_root: Control


func setup(required_canvas_layer: CanvasLayer, required_view_model: Variant, required_language: String) -> void:
    assert(required_canvas_layer != null)
    assert(required_view_model != null)
    canvas_layer = required_canvas_layer
    view_model = required_view_model
    language = required_language


func refresh() -> void:
    assert(canvas_layer != null)
    var settlement_value: Variant = view_model.snapshot.get("final_settlement", null)
    if not settlement_value is Dictionary:
        _clear()
        return

    var settlement: Dictionary = settlement_value as Dictionary
    var next_signature: String = JSON.stringify(settlement)
    if presentation_root != null and next_signature == settlement_signature:
        return

    _clear()
    settlement_signature = next_signature
    _build(settlement)


func is_visible() -> bool:
    return presentation_root != null


func _build(settlement: Dictionary) -> void:
    presentation_root = Control.new()
    presentation_root.name = "FinalResultsPresentation"
    presentation_root.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    presentation_root.mouse_filter = Control.MOUSE_FILTER_STOP
    presentation_root.z_index = 90
    canvas_layer.add_child(presentation_root)

    var dimmer: ColorRect = ColorRect.new()
    dimmer.name = "Dimmer"
    dimmer.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    dimmer.color = Color(0.0, 0.0, 0.0, 0.68)
    dimmer.mouse_filter = Control.MOUSE_FILTER_STOP
    presentation_root.add_child(dimmer)

    var center: CenterContainer = CenterContainer.new()
    center.name = "Center"
    center.set_anchors_and_offsets_preset(Control.PRESET_FULL_RECT)
    center.offset_left = 18.0
    center.offset_top = 18.0
    center.offset_right = -18.0
    center.offset_bottom = -18.0
    presentation_root.add_child(center)

    var panel: PanelContainer = PanelContainer.new()
    panel.name = "Panel"
    panel.custom_minimum_size = Vector2(690.0, 0.0)
    var panel_style: StyleBoxFlat = StyleBoxFlat.new()
    panel_style.bg_color = Color(0.965, 0.955, 0.925, 0.99)
    panel_style.border_color = Color(0.72, 0.61, 0.38, 0.82)
    panel_style.set_border_width_all(2)
    panel_style.set_corner_radius_all(18)
    panel_style.shadow_color = Color(0.0, 0.0, 0.0, 0.55)
    panel_style.shadow_size = 18
    panel.add_theme_stylebox_override("panel", panel_style)
    center.add_child(panel)

    var margin: MarginContainer = MarginContainer.new()
    margin.name = "Margin"
    margin.add_theme_constant_override("margin_left", 30)
    margin.add_theme_constant_override("margin_top", 24)
    margin.add_theme_constant_override("margin_right", 30)
    margin.add_theme_constant_override("margin_bottom", 24)
    panel.add_child(margin)

    var content: VBoxContainer = VBoxContainer.new()
    content.name = "Content"
    content.add_theme_constant_override("separation", 10)
    margin.add_child(content)

    content.add_child(_label(_copy("thanks"), 14, Color(0.48, 0.43, 0.34, 1.0), true))
    content.add_child(_label(_copy("results"), 30, Color(0.10, 0.09, 0.075, 1.0), true))

    var fund_micro: int = EvaMoneyScript.required_micro(settlement, "total_final_prize_fund_micro")
    content.add_child(_label(
        "%s  ·  %s EVA" % [_copy("fund"), EvaMoneyScript.format_micro(fund_micro)],
        15,
        Color(0.56, 0.38, 0.08, 1.0),
        true
    ))
    content.add_child(HSeparator.new())
    content.add_child(_build_header())

    var standings_value: Variant = settlement.get("standings", [])
    assert(standings_value is Array)
    var standings: Array = standings_value as Array
    assert(standings.size() >= 2 and standings.size() <= 6)
    for standing_value: Variant in standings:
        assert(standing_value is Dictionary)
        content.add_child(_build_standing_row(standing_value as Dictionary))

    content.add_child(HSeparator.new())
    content.add_child(_label(_copy("settled"), 12, Color(0.43, 0.41, 0.37, 1.0), false))
    var match_id: String = str(settlement.get("match_id", ""))
    assert(match_id != "")
    content.add_child(_label("%s: %s" % [_copy("match_id"), match_id], 10, Color(0.50, 0.48, 0.44, 1.0), false))


func _build_header() -> Control:
    var row: HBoxContainer = HBoxContainer.new()
    row.name = "ColumnHeader"
    row.add_theme_constant_override("separation", 8)
    row.add_child(_column_label(_copy("player"), 230.0, HORIZONTAL_ALIGNMENT_LEFT, 11, Color(0.45, 0.42, 0.37, 1.0), true))
    row.add_child(_column_label(_copy("game"), 120.0, HORIZONTAL_ALIGNMENT_RIGHT, 11, Color(0.45, 0.42, 0.37, 1.0), true))
    row.add_child(_column_label(_copy("prize"), 120.0, HORIZONTAL_ALIGNMENT_RIGHT, 11, Color(0.45, 0.42, 0.37, 1.0), true))
    row.add_child(_column_label(_copy("total"), 120.0, HORIZONTAL_ALIGNMENT_RIGHT, 11, Color(0.45, 0.42, 0.37, 1.0), true))
    return row


func _build_standing_row(standing: Dictionary) -> Control:
    var rank: int = int(standing.get("rank", 0))
    var player_id: String = str(standing.get("player_id", ""))
    var player_index: int = view_model.get_player_index(player_id)
    assert(rank > 0)
    assert(player_index >= 0 and player_index < PlayerPawnLayerScript.PlayerColors.size())

    var row_panel: PanelContainer = PanelContainer.new()
    row_panel.name = "Standing%d" % rank
    var row_style: StyleBoxFlat = StyleBoxFlat.new()
    var is_local: bool = player_id == view_model.local_player_id
    row_style.bg_color = Color(1.0, 1.0, 1.0, 0.82) if is_local else Color(0.91, 0.90, 0.86, 0.72)
    row_style.border_color = PlayerPawnLayerScript.PlayerColors[player_index]
    row_style.border_width_left = 5
    row_style.set_corner_radius_all(8)
    row_panel.add_theme_stylebox_override("panel", row_style)

    var row_margin: MarginContainer = MarginContainer.new()
    row_margin.add_theme_constant_override("margin_left", 12)
    row_margin.add_theme_constant_override("margin_top", 8)
    row_margin.add_theme_constant_override("margin_right", 10)
    row_margin.add_theme_constant_override("margin_bottom", 8)
    row_panel.add_child(row_margin)

    var row: HBoxContainer = HBoxContainer.new()
    row.add_theme_constant_override("separation", 8)
    row_margin.add_child(row)
    var player_text: String = "#%d  %s" % [rank, _player_label(player_id)]
    if is_local:
        player_text += "  ·  %s" % _copy("you")
    row.add_child(_column_label(player_text, 218.0, HORIZONTAL_ALIGNMENT_LEFT, 15, Color(0.10, 0.09, 0.075, 1.0), true))
    row.add_child(_money_column(standing, "gameplay_balance_micro"))
    row.add_child(_money_column(standing, "prize_award_micro"))
    row.add_child(_money_column(standing, "total_due_micro", true))
    return row_panel


func _money_column(source: Dictionary, field: String, emphasized: bool = false) -> Label:
    var amount_micro: int = EvaMoneyScript.required_micro(source, field)
    return _column_label(
        "%s EVA" % EvaMoneyScript.format_micro(amount_micro),
        120.0,
        HORIZONTAL_ALIGNMENT_RIGHT,
        14,
        Color(0.08, 0.22, 0.12, 1.0) if emphasized else Color(0.18, 0.17, 0.15, 1.0),
        emphasized
    )


func _column_label(
    text_value: String,
    width: float,
    alignment: HorizontalAlignment,
    font_size: int,
    color: Color,
    bold: bool
) -> Label:
    var label: Label = Label.new()
    label.text = text_value
    label.custom_minimum_size.x = width
    label.size_flags_horizontal = Control.SIZE_EXPAND_FILL
    label.horizontal_alignment = alignment
    label.add_theme_font_override("font", BoldFont if bold else RegularFont)
    label.add_theme_font_size_override("font_size", font_size)
    label.add_theme_color_override("font_color", color)
    return label


func _label(text_value: String, font_size: int, color: Color, bold: bool) -> Label:
    var label: Label = Label.new()
    label.text = text_value
    label.horizontal_alignment = HORIZONTAL_ALIGNMENT_CENTER
    label.add_theme_font_override("font", BoldFont if bold else RegularFont)
    label.add_theme_font_size_override("font_size", font_size)
    label.add_theme_color_override("font_color", color)
    return label


func _player_label(player_id: String) -> String:
    return "%s %d" % [_copy("player_name"), view_model.get_player_index(player_id) + 1]


func _copy(key: String) -> String:
    var localized: Dictionary = {
        "en": {
            "thanks": "THANK YOU FOR PLAYING",
            "results": "FINAL RESULTS",
            "fund": "FINAL PRIZE FUND",
            "player": "STANDING",
            "game": "GAME BALANCE",
            "prize": "PRIZE",
            "total": "TOTAL DUE",
            "settled": "Final results recorded by the Evanopolis game server.",
            "match_id": "Match ID",
            "you": "YOU",
            "player_name": "PLAYER",
        },
        "es": {
            "thanks": "GRACIAS POR JUGAR",
            "results": "RESULTADOS FINALES",
            "fund": "FONDO FINAL DE PREMIOS",
            "player": "CLASIFICACIÓN",
            "game": "SALDO DEL JUEGO",
            "prize": "PREMIO",
            "total": "TOTAL A PAGAR",
            "settled": "Resultados finales registrados por el servidor de Evanopolis.",
            "match_id": "ID de la partida",
            "you": "TÚ",
            "player_name": "JUGADOR",
        },
        "pt_br": {
            "thanks": "OBRIGADO POR JOGAR",
            "results": "RESULTADO FINAL",
            "fund": "FUNDO FINAL DE PRÊMIOS",
            "player": "CLASSIFICAÇÃO",
            "game": "SALDO DO JOGO",
            "prize": "PRÊMIO",
            "total": "TOTAL DEVIDO",
            "settled": "Resultado final registrado pelo servidor do Evanopolis.",
            "match_id": "ID da partida",
            "you": "VOCÊ",
            "player_name": "JOGADOR",
        },
    }
    var selected_language: String = language if localized.has(language) else "en"
    return str((localized[selected_language] as Dictionary)[key])


func _clear() -> void:
    settlement_signature = ""
    if presentation_root == null:
        return
    presentation_root.queue_free()
    presentation_root = null
