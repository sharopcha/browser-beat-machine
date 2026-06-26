import 'package:flutter/material.dart';
import 'dart:math' as math;

class RotaryKnob extends StatefulWidget {
  final double value; // 0.0 to 1.0
  final ValueChanged<double>? onChanged;
  final double size;
  final bool hasDetent;

  const RotaryKnob({
    Key? key,
    this.value = 0.5,
    this.onChanged,
    this.size = 50,
    this.hasDetent = false,
  }) : super(key: key);

  @override
  _RotaryKnobState createState() => _RotaryKnobState();
}

class _RotaryKnobState extends State<RotaryKnob> {
  double _currentValue = 0.5;

  @override
  void initState() {
    super.initState();
    _currentValue = widget.value;
  }

  @override
  void didUpdateWidget(RotaryKnob oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.value != widget.value) {
      _currentValue = widget.value;
    }
  }

  void _handleDrag(DragUpdateDetails details) {
    setState(() {
      _currentValue -= details.delta.dy * 0.01;
      _currentValue = _currentValue.clamp(0.0, 1.0);
    });
    if (widget.onChanged != null) {
      widget.onChanged!(_currentValue);
    }
  }

  @override
  Widget build(BuildContext context) {
    // Convert 0..1 to an angle between -135 and +135 degrees
    final angle = -135.0 + (_currentValue * 270.0);
    final radians = angle * math.pi / 180.0;

    return GestureDetector(
      onVerticalDragUpdate: _handleDrag,
      child: Container(
        width: widget.size,
        height: widget.size,
        margin: const EdgeInsets.symmetric(horizontal: 8),
        decoration: BoxDecoration(
          shape: BoxShape.circle,
          gradient: const LinearGradient(
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
            colors: [Color(0xFF3A3A3C), Color(0xFF1C1C1E)],
          ),
          boxShadow: [
            BoxShadow(
              color: Colors.black.withOpacity(0.5),
              blurRadius: 4,
              offset: const Offset(0, 2),
            ),
          ],
        ),
        child: Transform.rotate(
          angle: radians,
          child: Align(
            alignment: Alignment.topCenter,
            child: Container(
              margin: EdgeInsets.only(top: widget.size * 0.1),
              width: 2,
              height: widget.size * 0.25,
              color: Colors.white,
            ),
          ),
        ),
      ),
    );
  }
}
