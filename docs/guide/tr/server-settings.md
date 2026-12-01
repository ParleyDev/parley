---
title: Sunucu kurmak
section: Sunucu yönetmek
summary: Ad, simge ve banner, davetler, kanallar, emojiler ve çıkartmalar, karşılama ve ilk katılım, şablonlar ve dahası.
source: 6aaccbb603f1
---

Sunucunun adına tıklayarak sunucu menüsünü aç, ardından **Sunucu Ayarları**'nı seç. Yalnızca değiştirme iznin olan sayfaları görürsün. Sunucu sahibi her şeyi görür. Kullanıcı Ayarları ile aynı pencerede açılır; bir sayfayı bulmak için listenin üstündeki arama kutusuna yaz.

![Sunucu Profili sayfasında Sunucu Ayarları](shot:server-settings)

## Ad, simge ve banner

**Sunucu Profili** sayfasında:

- **Simge**: en fazla 8 MB kare bir resim.
- **Sunucu adı**: en fazla 100 karakter. **Açıklama**: en fazla 300.
- **Sunucu banner'ı**: kanal listesinin üstündeki resim. 16:9 oranında kırpılır; ideali 1920×1080. Hareketli GIF, APNG ve WebP hareketli kalır.
- **Sistem mesajları kanalı**: Parley'nin yeni üyeleri karşıladığı yer. İstersen üyeleri el sallayarak selam vermeye teşvik eder.
- **Yeni üyeler için varsayılan kanal**: Keşfet'ten ya da kanal belirtmeyen bir davetten katılanların geldiği yer. Ayarlanmazsa ilk metin kanalına gelirler.
- **Sunucu kuralları**: en fazla 4.000 karakter. Yeni gelenlerin önce kabul etmesi için **Üyeler sohbet etmeden önce kuralları kabul etmeli** seçeneğini işaretle.
- Yeni üyeler için **Varsayılan bildirim ayarları** ve üyelerin **mesaj zamanlayıp** zamanlayamayacağı.

Bir resim seçtikten sonra çerçevelemek için sürükle ve yakınlaştır. Daha sonra yeniden çerçevelemek için **Ayarla**'ya tıkla.

Burada ayrıca:

- **Sunucu Teması**: sunucuya kendi renklerini ver. Üyeler bunları görmeyi seçebilir.
- **Sunucu Etiketi**: üyelerin adlarının yanında taşıyabileceği kısa bir etiket ve rozet.
- **Analizler**: kaç kişinin katılıp kaldığı, ne kadar hareketli olduğu ve hangi kanalların en popüler olduğu.

## İnsanları davet etmek

Paylaşılacak bir bağlantı için sunucu menüsünde **Kişileri Davet Et**'e tıkla. Sunucu Ayarları'ndaki **Davetler** sayfasında özel davetler oluşturabilirsin:

- **Şu süre sonra sona erer**: 30 dakikadan 30 güne kadar ya da asla.
- **En fazla kullanım sayısı**: 1'den 100'e kadar ya da sınırsız.
- **Geçici üyelik ver**: kendilerine bir rol verilmedikçe insanlar oturumu kapattıklarında otomatik olarak ayrılır.

İnsanları belirli bir kanala davet etmek için kanala sağ tıkla ve **Kişileri Davet Et**'i seç. Daveti kabul edenler o kanala gelir; ses kanalı ya da sahnede ise kanalın **Sesliye Katıl** ekranına. **Davet bağlantısını düzenle**'de kanalı **Davet edilecek yer** altından da seçebilirsin. Sunucu menüsünden yapılan davetler sunucunun varsayılan kanalına götürür ve **Davetler** her davetin kanalını gösterir.

Her etkin davet listelenir; birini iptal etmek için **İptal et** var. Keşfet'te listelenen herkese açık sunucuların özel bir **kişisel** bağlantısı da olabilir.

**Erişim**: insanları elle onaylamak için **Yeni üyeleri sohbet etmeden önce incele**'yi aç ve birkaç soru yaz. Başvurular senin **Onayla** veya **Reddet** demeni bekler.

## Kanallar ve kategoriler

- **Kanal Oluştur** sunucu menüsündedir ya da bir kategorinin yanındaki **+**'ya tıkla. Türler için bkz. [Kanallar](channels#kinds-of-channel).
- Sıralarını değiştirmek için kanalları ve kategorileri sürükle.
- Bir kanala sağ tıkla ve şunlar için **Kanalı Düzenle**'yi seç:
  - konusu ve **Yavaş mod**
  - **Yaş sınırlı** ve **Spoiler** ayarları. Yaş sınırlı bir kanal yalnızca 18 yaşında veya daha büyük olduğu onaylanmış üyelere açıktır; diğer herkes onu kilitli görür. Bunu bir kategori için açarsan içindeki her kanal kısıtlanır. Yeniden kapatmayı yalnızca kendisi de onaylanmış biri yapabilir.
  - sesli kanallar için: **kullanıcı sınırı**, görüntü ve ses kalitesi ve **uçtan uca şifreleme**
  - forum **Etiketler**'i
  - **İzinler**: bkz. [Roller ve izinler](roles-and-permissions#channel-permissions)

## Emojiler, çıkartmalar ve sesler

| | Sınır | Dosyalar |
|---|---|---|
| **Emoji** | Sunucu başına 100 | 512 KB'tan küçük PNG, JPEG, GIF veya WebP. Adlar 2 ila 32 harf, rakam veya `_`. |
| **Çıkartmalar** | Sunucu başına 60 | 1 MB'tan küçük. En iyisi 320×320 piksel. |
| **Ses Panosu** | Sunucu başına 48 | 512 KB'tan küçük MP3, OGG, WAV, WebM veya M4A (yaklaşık 5 saniye). |

Üyeler özel emojilerini içinde oldukları her sunucuda kullanabilir.

## Yeni üyeleri karşılamak

- **Karşılama Ekranı**: biri katıldığında gösterilen, en fazla 5 önerilen kanal içeren bir selamlama.
- **İlk Katılım**: yeni gelenler için sorular ("Seni buraya ne getirdi?"). Her cevap onlara roller ve kanallar verebilir, böylece insanlar kendileriyle ilgili olanı görür. Soruları **Zorunlu** olarak işaretle ya da birden fazla cevaba izin ver.
- **Kurallar**: Sunucu Profili'nde ayarlanır. Üyeler mesaj yazmadan önce **Kabul ediyorum**'a tıklar.

## Sunucunun içindeki topluluklar

Büyük bir sunucuda kanalları [topluluklar](channels#communities) halinde grupla. Her birinin kendi sayfası ve yöneticileri olur.

- Kanal listesinde **Topluluklar**'ın yanındaki **+** ile bir tane oluştur.
- Sayfasını aç ve **Düzenle**'ye tıkla. Şunları ayarlayabilirsin:
  - simgesi, adı ve açıklaması
  - bir web adresi
  - bir **Hakkında** bölümü ve **Bağlantılar**
  - onunla kimin ilgilendiği ve kanalları
- **Başlık resmi ekle** sayfaya bir banner verir:
  - En iyisi 1600 piksel veya daha geniş resimler.
  - **Doldur** veya **Sığdır**'ı seçmek, hizalama ızgarasıyla hizalamak ve yakınlaştırmak için **Ayarla**'ya tıkla.
  - Önizlemeler bir telefonda, bir dizüstünde ve geniş bir ekranda nasıl göründüğünü gösterir.
- **Topluluğu sil** düzenleme çubuğunun en üstündedir. Topluluğun kanallarını ve mesajlarını da siler.

## Bulunmak

- **Keşif**: sunucuyu bir kategori, açıklama ve banner'la Keşfet'te listele. Önce bir yönetici inceler.
- **Widget**: web siteni için gömülebilir bir kutu; kimin çevrimiçi olduğunu bir **Katıl** düğmesiyle gösterir.
- **Rozet**: bir README veya web sitesi için canlı bir "Bize katıl" rozeti.

## Sunucu şablonları

**Sunucu Ayarları → Sunucu Şablonu**, başkalarının tıpkı seninki gibi bir sunucu başlatabilmesi için sunucunun yapısını (rollerini, kategorilerini, kanallarını, izinlerini ve birkaç ayarını) paylaşır. Mesajlar, üyeler ve emojiler asla kopyalanmaz.

- **Şablon dosyasını indir** sunucuyu şu anki haliyle bir `.json` dosyası olarak kaydeder. Yapının yedeği olarak sakla ya da birine gönder. Bağlantı gerekmez.
- **Bağlantı paylaş**: şablona bir başlık ve açıklama ver, sonra **Şablon Oluştur**. Bağlantı aynı kalır; sunucunu değiştirdikten sonra bağlantının yeni yapıyı vermesi için **Şablonu Senkronize Et**'e tıkla. **Şablonu Sil** bağlantıyı kapatır.

Herkes herhangi bir Parley sunucusunda **Bir Sunucu Ekle → Şablon Kullan** ile bir şablon dosyasından veya bağlantısından sunucu oluşturabilir. Bkz. [Şablondan başlamak](joining-servers#starting-from-a-template).

Bir şablon bağlantısını açanlar neleri kurduğunu görür ve ondan sunucu oluşturabilir ya da dosya olarak indirebilir.

## Devretmek veya kapatmak

Bunlar listenin en altındadır, yalnızca sunucu sahibi için:

- **Sahipliği Aktar** sunucuyu başka bir üyeye devreder.
- **Sunucuyu Sil**: onaylamak için sunucunun adını ve parolanı yaz. Fikrini mi değiştirdin? **Kullanıcı Ayarları → Hesap** bölümünden geri yüklemek için **7 gün** süren var.
