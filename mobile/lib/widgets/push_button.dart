import 'package:flutter/material.dart';

class PushButton extends StatefulWidget {
  final String? label;
  final IconData? icon;
  final bool active;
  final Color activeColor;
  final VoidCallback? onTap;
  final VoidCallback? onDown;
  final VoidCallback? onUp;
  final bool isWide;
  final double height;
  final double width;

  const PushButton({
    Key? key,
    this.label,
    this.icon,
    this.active = false,
    this.activeColor = Colors.white,
    this.onTap,
    this.onDown,
    this.onUp,
    this.isWide = false,
    this.height = 40,
    this.width = 44,
  }) : super(key: key);

  @override
  _PushButtonState createState() => _PushButtonState();
}

class _PushButtonState extends State<PushButton> {
  bool _pressed = false;

  @override
  Widget build(BuildContext context) {
    final isLit = widget.active || _pressed;
    final color = isLit ? widget.activeColor : const Color(0xFFA0A0A0);
    final bgColor = isLit ? widget.activeColor.withOpacity(0.15) : const Color(0xFF252526);
    final borderColor = isLit ? widget.activeColor : const Color(0xFF333333);

    return GestureDetector(
      onTapDown: (_) {
        setState(() => _pressed = true);
        if (widget.onDown != null) widget.onDown!();
      },
      onTapUp: (_) {
        setState(() => _pressed = false);
        if (widget.onUp != null) widget.onUp!();
        if (widget.onTap != null) widget.onTap!();
      },
      onTapCancel: () {
        setState(() => _pressed = false);
        if (widget.onUp != null) widget.onUp!();
      },
      child: Container(
        width: widget.isWide ? widget.width * 2 + 4 : widget.width,
        height: widget.height,
        margin: const EdgeInsets.all(2),
        decoration: BoxDecoration(
          color: bgColor,
          borderRadius: BorderRadius.circular(4),
          border: Border.all(color: borderColor, width: 1.5),
        ),
        alignment: Alignment.center,
        child: widget.icon != null
            ? Icon(widget.icon, color: color, size: 20)
            : Text(
                widget.label ?? '',
                textAlign: TextAlign.center,
                style: TextStyle(
                  color: color,
                  fontSize: 10,
                  fontWeight: FontWeight.w600,
                  height: 1.1,
                ),
              ),
      ),
    );
  }
}
