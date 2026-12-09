package br.com.octaos.bancada;

import android.app.Activity;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.ColorDrawable;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

// Aplicativo da bancada: uma casca que abre a tela /bancada do OctaOS em tela cheia,
// com a tela do aparelho sempre ligada. As abas e as regras ficam no sistema; aqui só
// há a navegação restrita (Regras.destino), a tela de "sem conexão" e a recarga diária.
public class MainActivity extends Activity {
  private static final int FUNDO = Color.rgb(0x0f, 0x17, 0x2a);
  private static final long CONFERIR_RECARGA_MS = 10L * 60 * 1000;
  // Proteção contra vai-e-volta: mais que isso de retornos ao início em 10 s vira "sem conexão"
  private static final int MAX_RETORNOS = 5;

  private final Handler relogio = new Handler(Looper.getMainLooper());
  private FrameLayout raiz;
  private WebView web;
  private View semConexao;
  private boolean falhou;
  private long ultimaCarga;
  private long ultimoToque;
  private long inicioDosRetornos;
  private int retornos;

  private final Runnable novaTentativa = new Runnable() {
    @Override public void run() { tentarDeNovo(); }
  };

  private final Runnable conferirRecarga = new Runnable() {
    @Override public void run() {
      long agora = SystemClock.elapsedRealtime();
      if (web != null && !falhou && Regras.horaDeRecarregar(agora, ultimaCarga, ultimoToque)) {
        // Marca já, para não recarregar em sequência se a página demorar
        ultimaCarga = agora;
        web.reload();
      }
      relogio.postDelayed(this, CONFERIR_RECARGA_MS);
    }
  };

  @Override protected void onCreate(Bundle estado) {
    super.onCreate(estado);
    // A tela do aparelho fica ligada enquanto o aplicativo estiver na frente
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    getWindow().setBackgroundDrawable(new ColorDrawable(FUNDO));
    getWindow().setStatusBarColor(FUNDO);
    getWindow().setNavigationBarColor(FUNDO);

    long agora = SystemClock.elapsedRealtime();
    ultimaCarga = agora;
    ultimoToque = agora;

    raiz = new FrameLayout(this);
    raiz.setBackgroundColor(FUNDO);
    web = novaWebView();
    raiz.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    semConexao = telaSemConexao();
    semConexao.setVisibility(View.GONE);
    raiz.addView(semConexao, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    setContentView(raiz);

    web.loadUrl(Regras.INICIO);
  }

  private WebView novaWebView() {
    WebView w = new WebView(this);
    w.setBackgroundColor(FUNDO);
    WebSettings s = w.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setGeolocationEnabled(false);
    s.setSupportMultipleWindows(false);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
    s.setTextZoom(100);
    // A sessão do login fica nos cookies do aplicativo
    CookieManager.getInstance().setAcceptCookie(true);
    w.setWebViewClient(new Cliente());
    return w;
  }

  private View telaSemConexao() {
    float dp = getResources().getDisplayMetrics().density;
    LinearLayout caixa = new LinearLayout(this);
    caixa.setOrientation(LinearLayout.VERTICAL);
    caixa.setGravity(Gravity.CENTER);
    caixa.setBackgroundColor(FUNDO);
    int margem = (int) (28 * dp);
    caixa.setPadding(margem, margem, margem, margem);

    TextView titulo = new TextView(this);
    titulo.setText("Sem conexão com o sistema");
    titulo.setTextColor(Color.rgb(0xf8, 0xfa, 0xfc));
    titulo.setTextSize(26);
    titulo.setTypeface(Typeface.DEFAULT_BOLD);
    titulo.setGravity(Gravity.CENTER);
    caixa.addView(titulo);

    TextView texto = new TextView(this);
    texto.setText("Confira a internet do aparelho. O aplicativo tenta de novo sozinho a cada 15 segundos.");
    texto.setTextColor(Color.rgb(0x94, 0xa3, 0xb8));
    texto.setTextSize(16);
    texto.setGravity(Gravity.CENTER);
    texto.setPadding(0, (int) (10 * dp), 0, (int) (22 * dp));
    caixa.addView(texto);

    Button botao = new Button(this);
    botao.setText("Tentar de novo");
    botao.setAllCaps(false);
    botao.setTextSize(18);
    botao.setOnClickListener(new View.OnClickListener() {
      @Override public void onClick(View v) { tentarDeNovo(); }
    });
    caixa.addView(botao, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, (int) (56 * dp)));
    return caixa;
  }

  private void mostrarFalha() {
    falhou = true;
    semConexao.setVisibility(View.VISIBLE);
    if (web != null) web.setVisibility(View.INVISIBLE);
    relogio.removeCallbacks(novaTentativa);
    relogio.postDelayed(novaTentativa, Regras.NOVA_TENTATIVA_MS);
  }

  private void tentarDeNovo() {
    relogio.removeCallbacks(novaTentativa);
    if (web == null) return;
    falhou = false;
    retornos = 0;
    web.loadUrl(Regras.INICIO);
  }

  // Outra tela do sistema (o painel, depois do login) volta para a bancada
  private void voltarAoInicio(WebView view) {
    long agora = SystemClock.elapsedRealtime();
    if (agora - inicioDosRetornos > 10_000) { inicioDosRetornos = agora; retornos = 0; }
    if (++retornos > MAX_RETORNOS) { view.stopLoading(); mostrarFalha(); return; }
    view.loadUrl(Regras.INICIO);
  }

  private boolean barrar(WebView view, String url) {
    switch (Regras.destino(url)) {
      case PERMITIR: return false;
      case VOLTAR_AO_INICIO: voltarAoInicio(view); return true;
      default: return true;
    }
  }

  private final class Cliente extends WebViewClient {
    @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest pedido) {
      return barrar(view, pedido.getUrl().toString());
    }

    @SuppressWarnings("deprecation")
    @Override public boolean shouldOverrideUrlLoading(WebView view, String url) {
      return barrar(view, url);
    }

    // Trocas de tela feitas pelo próprio site (sem carregar página nova) só aparecem aqui
    @Override public void doUpdateVisitedHistory(WebView view, String url, boolean recarga) {
      super.doUpdateVisitedHistory(view, url, recarga);
      if (Regras.destino(url) != Regras.Destino.PERMITIR) voltarAoInicio(view);
    }

    @Override public void onPageStarted(WebView view, String url, Bitmap icone) {
      super.onPageStarted(view, url, icone);
    }

    @Override public void onPageFinished(WebView view, String url) {
      super.onPageFinished(view, url);
      if (falhou) return;
      ultimaCarga = SystemClock.elapsedRealtime();
      semConexao.setVisibility(View.GONE);
      view.setVisibility(View.VISIBLE);
    }

    @Override public void onReceivedError(WebView view, WebResourceRequest pedido, WebResourceError erro) {
      if (pedido.isForMainFrame()) mostrarFalha();
    }

    @SuppressWarnings("deprecation")
    @Override public void onReceivedError(WebView view, int codigo, String descricao, String url) {
      // Antes do Android 6 só existe este aviso, e ele vale para a página principal
      if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) mostrarFalha();
    }

    // Erro do servidor (502, 504...) na página principal: sem isto a página de erro ficaria na tela
    // até a recarga do dia seguinte, já que o aplicativo não tem botão de recarregar
    @Override public void onReceivedHttpError(WebView view, WebResourceRequest pedido, WebResourceResponse resposta) {
      if (pedido.isForMainFrame() && Regras.erroDeServidor(resposta.getStatusCode())) mostrarFalha();
    }

    @Override public void onReceivedSslError(WebView view, SslErrorHandler decisao, SslError erro) {
      // Certificado inválido nunca é aceito
      decisao.cancel();
      mostrarFalha();
    }

    @Override public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detalhe) {
      // O navegador embutido caiu (falta de memória, por exemplo): monta outro em vez de fechar o aplicativo
      if (view == web) {
        raiz.removeView(web);
        web.destroy();
        web = novaWebView();
        raiz.addView(web, 0, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        tentarDeNovo();
      }
      return true;
    }
  }

  @Override public boolean dispatchTouchEvent(MotionEvent toque) {
    ultimoToque = SystemClock.elapsedRealtime();
    return super.dispatchTouchEvent(toque);
  }

  @Override protected void onResume() {
    super.onResume();
    if (web != null) web.onResume();
    relogio.removeCallbacks(conferirRecarga);
    relogio.postDelayed(conferirRecarga, CONFERIR_RECARGA_MS);
  }

  @Override protected void onPause() {
    relogio.removeCallbacks(conferirRecarga);
    if (web != null) web.onPause();
    // Grava a sessão em disco, para o login não se perder se o aparelho reiniciar
    CookieManager.getInstance().flush();
    super.onPause();
  }

  @Override protected void onDestroy() {
    relogio.removeCallbacksAndMessages(null);
    if (web != null) { raiz.removeView(web); web.destroy(); web = null; }
    super.onDestroy();
  }

  // O botão voltar não fecha o aplicativo
  @SuppressWarnings("deprecation")
  @Override public void onBackPressed() { }
}
